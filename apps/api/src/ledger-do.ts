import { DurableObject } from 'cloudflare:workers';
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';

import { schema } from '@mt/db';
import {
  adjustBalance,
  createTransaction,
  createTransfer,
  deleteTrashedTransactions,
  deleteTrashedTransfer,
  importTransactions,
  isBatchAbort,
  ledgerStats,
  linkRefund,
  linkTransfer,
  rebuildBalances,
  runAutomations,
  purgeTrash,
  restoreTransaction,
  restoreTransactions,
  setTransactionLabels,
  setTransferTrashed,
  trashTransaction,
  trashTransactions,
  unlinkRefund,
  unlinkTransfer,
  PlannedFlipError,
  updateTransaction,
  updateTransfer,
  type AdjustBalanceInput,
  type CreateTransactionInput,
  type CreateTransferInput,
  type AutomationRun,
  type ImportTransactionRow,
  type LinkRefundInput,
  type RefundLink,
  type UpdateTransactionInput,
  type UpdateTransferInput,
} from '@mt/ledger';
import type { BaseCurrencyChangeDto } from '@mt/shared';

import type { Bindings } from './env';
import { createAccount, type CreateAccountInput } from './lib/accounts';
import { loadAutomations, settleAutomations } from './lib/automations';
import {
  ACCOUNTS_PER_RUN,
  CHANGE_KEY,
  answersExisting,
  backoffFor,
  idOf,
  logChange,
  newChange,
  statusOf,
  type ChangeBaseCurrencyInput,
  type ChangeBaseCurrencyResult,
  type ChangeId,
  type ChangeRecord,
} from './lib/base-currency';
import { setCreditLimit, type AccountFields } from './lib/credit-limit';
import { getDb } from './lib/db';
import { DEMO_KEY, DEMO_REMOVAL_RETRY_MS, logDemo, nextAlarmTime, type DemoRecord } from './lib/demo';
import { assertKnownCurrency, assertOwnCategory, assertOwnPayee, assertOwnTags } from './lib/ownership';
import {
  deleteAccountAndRules,
  deleteRule,
  matchOccurrence,
  recordOccurrence,
  recordOccurrences,
  skipOccurrence,
  unmatchOccurrence,
  updateRule,
  type RulePatch,
  type SkipRecurringResult,
} from './lib/recurring';
import { accountCurrency, computeRefAmount, refConverter, refConverterInBase } from './lib/ref-amount';
import { restoreStatements, type ParsedBackup } from './lib/restore';
import { revalueAccount } from './lib/revalue';
import { buildSampleBackup, MissingRateError, SAMPLE_BASE_CURRENCY, seededIds } from './lib/sample-data';
import { hasSplits, replaceSplits, type ReplaceSplitsResult, type SplitInput } from './lib/splits';
import { deleteUserData } from './lib/user-data';

type WithoutUser<T> = Omit<T, 'userId'>;

/** A write that can be refused for a reason the endpoint reports in its own body. */
export type UpdateTransactionResult =
  | { ok: true }
  | { ok: false; error: 'transaction_has_splits' | 'planned_flip_not_allowed' };

/** A row of an import before it is priced; `row` is its spreadsheet row number, for the problems reported. */
export type ImportRowInput = Omit<ImportTransactionRow, 'refAmount'> & { row: number };

/** A file is refused as a whole when a row has no exchange rate to the base currency. */
export type ImportResult =
  | { ok: true; batchId: string; imported: number }
  | { ok: false; error: 'invalid_csv'; problems: { row: number; message: string }[] };

/** Why an account could not be deleted. */
export type RemoveAccountResult =
  | { ok: true }
  | { ok: false; error: 'not_found' }
  | { ok: false; error: 'account_has_transactions'; count: number };

/** Why a restore did not happen; every one of them leaves the account as it was. */
type RestoreError = 'account_not_empty' | 'restore_conflict' | 'invalid_backup';
export type RestoreResult = { ok: true } | { ok: false; error: RestoreError };

/** Why the sample data was not seeded; every one of them leaves the account as it was. */
export type SeedSampleDataResult = { ok: true } | { ok: false; error: RestoreError | 'missing_rates' };

/**
 * Single writer of one user's ledger. D1 calls are asynchronous and a Durable Object interleaves requests at every
 * await on them, so operations are chained explicitly: each one starts only after the previous one finished.
 * With the writer serialized, the compare-and-set inside `@mt/ledger` never loses, so there are no retries;
 * it stays in place as the last line of defence against any writer that bypasses this object.
 *
 * The user is the object's name (`getByName(userId)`), never a parameter, so a caller cannot write to another
 * user's ledger by passing a different id.
 */
export class LedgerDO extends DurableObject<Bindings> {
  #tail: Promise<unknown> = Promise.resolve();

  /**
   * A change that was running when the object was reset continues with its next account step, queued before any call
   * that arrives. Nothing else waits on it: the step is not awaited. A change that waits on a backoff (`attempts > 0`)
   * is left to its alarm, so a wake-up does not retry the failing account early.
   */
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const record = await ctx.storage.get<ChangeRecord>(CHANGE_KEY);
      if (record?.state !== 'running' || record.attempts > 0) return;
      const id = idOf(record);
      this.#serial(() => this.#step(id)).catch((error) => console.error('base currency step failed', error));
    });
  }

  #userId(): string {
    const name = this.ctx.id.name;
    if (!name) throw new Error('LedgerDO must be addressed by name (getByName(userId))');
    return name;
  }

  #serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(operation);
    this.#tail = result.catch(() => undefined);
    return result;
  }

  /**
   * Creates a transaction with its payee and tags in one atomic batch. Ownership of the category, payee and tags is
   * checked and, without `refAmount`, the amount is priced here, inside the queue, so it is always priced in the
   * base currency that is current when the write runs.
   *
   * With `applyAutomations`, a real row is run through the user's automations after it is priced, and the first one
   * that matches changes the row before it is written (see `runAutomations`). A planned row is never changed.
   */
  createTransaction(
    input: Omit<WithoutUser<CreateTransactionInput>, 'refAmount'> & {
      refAmount?: string;
      applyAutomations?: boolean;
    },
  ): Promise<string> {
    return this.#serial(async () => {
      const { applyAutomations, ...fields } = input;
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      await assertOwnCategory(db, userId, fields.categoryId);
      await assertOwnPayee(db, userId, fields.payeeId);
      await assertOwnTags(db, userId, fields.tagIds);
      await assertKnownCurrency(db, fields.originalCurrencyCode);
      const currencyCode = await accountCurrency(db, userId, fields.accountId);
      const refAmount =
        fields.refAmount ??
        (await computeRefAmount(db, { userId, currencyCode, amount: fields.amount, time: fields.time }));
      const write = { ...fields, refAmount, userId };

      const automations = applyAutomations && !fields.isPlanned ? await loadAutomations(db, userId) : null;
      if (!automations) return createTransaction(this.env.DB, write);

      const run = runAutomations(
        {
          accountId: fields.accountId,
          currencyCode,
          type: fields.type,
          amount: fields.amount,
          refAmount,
          time: fields.time,
          categoryId: fields.categoryId ?? null,
          payeeId: fields.payeeId ?? null,
          tagIds: fields.tagIds ?? [],
          note: fields.note ?? null,
          excludeFromStats: fields.excludeFromStats ?? false,
        },
        automations.rules,
        automations.exists,
      );
      const { categoryId, payeeId, tagIds, note, excludeFromStats } = run.row;
      const id = await createTransaction(this.env.DB, {
        ...write,
        categoryId,
        payeeId,
        tagIds,
        note,
        excludeFromStats,
      });
      await settleAutomations(this.env.DB, userId, [run]);
      return id;
    });
  }

  setTransferTrashed(transferId: string, trashed: boolean): Promise<void> {
    return this.#serial(() => setTransferTrashed(this.env.DB, { userId: this.#userId(), transferId, trashed }));
  }

  /** Records a recurring payment's next occurrences (see `recordOccurrences`). */
  recordRecurring(
    ruleId: string,
    opts: { limit: number; through?: string; amount?: string; auto?: boolean },
  ): Promise<number> {
    return this.#serial(() => recordOccurrences(this.env, this.#userId(), ruleId, opts));
  }

  /** Records one occurrence of a recurring payment (see `recordOccurrence`). */
  recordOccurrence(ruleId: string, day: string, amount?: string) {
    return this.#serial(() => recordOccurrence(this.env, this.#userId(), ruleId, day, amount));
  }

  /** Matches an existing transaction to one occurrence (see `matchOccurrence`). */
  matchOccurrence(ruleId: string, day: string, transactionId: string) {
    return this.#serial(() => matchOccurrence(this.env, this.#userId(), ruleId, day, transactionId));
  }

  /** Unmatches the payment of one occurrence (see `unmatchOccurrence`). */
  unmatchOccurrence(ruleId: string, day: string) {
    return this.#serial(() => unmatchOccurrence(this.env, this.#userId(), ruleId, day));
  }

  /** Skips a recurring payment's next occurrence (see `skipOccurrence`). */
  skipRecurring(ruleId: string): Promise<SkipRecurringResult> {
    return this.#serial(() => skipOccurrence(this.env, this.#userId(), ruleId));
  }

  /** Edits a recurring payment (see `updateRule`). */
  updateRecurring(ruleId: string, patch: RulePatch) {
    return this.#serial(() => updateRule(this.env, this.#userId(), ruleId, patch));
  }

  /** Deletes a recurring payment and keeps its transactions (see `deleteRule`). */
  deleteRecurring(ruleId: string): Promise<void> {
    return this.#serial(() => deleteRule(this.env, this.#userId(), ruleId));
  }

  /**
   * Saves a new base currency and starts converting the accounts one by one, or answers the change that already
   * exists (see `answersExisting`). The change record and the alarm are written before the D1 save, in this same task,
   * so a reset between the two never leaves a saved currency with nothing to revalue it; the first account step queues
   * behind this task, so it cannot run before the save. If the save throws, the previous record and its alarm are put
   * back, or deleted when there was none.
   */
  changeBaseCurrency(input: ChangeBaseCurrencyInput): Promise<ChangeBaseCurrencyResult> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      const { baseCurrencyCode, clearBudgetAmounts } = input;
      const [settings] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
      const stored = settings?.baseCurrencyCode ?? null;
      const record = await this.ctx.storage.get<ChangeRecord>(CHANGE_KEY);

      const ownLines = db
        .select({ id: schema.budgetLines.id })
        .from(schema.budgetLines)
        .where(eq(schema.budgetLines.userId, userId));
      if (baseCurrencyCode !== stored && !clearBudgetAmounts) {
        const [{ total } = { total: 0 }] = await db
          .select({ total: count() })
          .from(schema.budgetAssignments)
          .where(inArray(schema.budgetAssignments.lineId, ownLines));
        if (total > 0) return { ok: false, error: 'base_currency_locked_by_budget', count: total };
      }

      if (record && answersExisting(stored, baseCurrencyCode, record)) return { ok: true, status: statusOf(record) };

      const accounts = await db
        .select({ id: schema.accounts.id })
        .from(schema.accounts)
        .where(eq(schema.accounts.userId, userId))
        .orderBy(asc(schema.accounts.id));
      const started = newChange(
        baseCurrencyCode,
        accounts.map((account) => account.id),
        new Date(),
      );
      const previousAlarm = await this.ctx.storage.getAlarm();
      await this.ctx.storage.put(CHANGE_KEY, started);
      if (started.state === 'running') await this.#arm(Date.now());

      const save = db
        .insert(schema.userSettings)
        .values({ userId, baseCurrencyCode })
        .onConflictDoUpdate({ target: schema.userSettings.userId, set: { baseCurrencyCode } });
      try {
        if (clearBudgetAmounts) {
          await db.batch([
            db.delete(schema.budgetAssignments).where(inArray(schema.budgetAssignments.lineId, ownLines)),
            save,
          ]);
        } else {
          await db.batch([save]);
        }
      } catch (error) {
        if (record) {
          await this.ctx.storage.put(CHANGE_KEY, record);
          if (record.state === 'running') await this.#arm(previousAlarm ?? Date.now());
          else await this.#arm(null);
        } else {
          await this.ctx.storage.delete(CHANGE_KEY);
          await this.#arm(null);
        }
        throw error;
      }

      logChange('started', userId, started);
      if (started.state === 'done') logChange('done', userId, started);
      return { ok: true, status: statusOf(started) };
    });
  }

  /** The newest base currency change, read from storage without waiting behind the ledger writes. */
  async baseCurrencyChange(): Promise<BaseCurrencyChangeDto | null> {
    const record = await this.ctx.storage.get<ChangeRecord>(CHANGE_KEY);
    return record ? statusOf(record) : null;
  }

  /**
   * Converts up to `ACCOUNTS_PER_RUN` accounts of the running change, each as its own task on the queue so other
   * writes run in between. A step sets the alarm again while accounts remain. It never throws: a failed account is
   * retried by its own backoff, and the platform's retry of an uncaught alarm is only a backstop.
   */
  async alarm(): Promise<void> {
    try {
      if (await this.#removeExpiredDemo()) return;
      // Read and re-arm in one task: a change started in between is not left without its alarm, or with a deleted one.
      const record = await this.#serial(async () => {
        const current = await this.ctx.storage.get<ChangeRecord>(CHANGE_KEY);
        if (current?.state === 'running') return current;
        // This run consumed the alarm; a demo that has not expired yet still needs its own.
        await this.#arm(null);
        return null;
      });
      if (!record) return;
      const id = idOf(record);
      for (let run = 0; run < ACCOUNTS_PER_RUN; run++) {
        if ((await this.#serial(() => this.#step(id))) !== 'continue') return;
        // An expiry that falls due between two accounts is not made to wait for the rest of the run.
        if (await this.#removeExpiredDemo()) return;
      }
    } catch (error) {
      console.error('base currency alarm failed', error);
    }
  }

  /**
   * Sets the single alarm to the earlier of `revalueAt` (the next revalue run, null when none is due) and the demo's
   * expiry, and deletes it when neither is set. Every alarm write goes through here, so a revalue never pushes a
   * demo's expiry later (ADR-0007). Callers run inside the queue.
   */
  async #arm(revalueAt: number | null): Promise<void> {
    const demo = await this.ctx.storage.get<DemoRecord>(DEMO_KEY);
    const at = nextAlarmTime(revalueAt, demo?.expiresAt ?? null);
    if (at === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(at);
  }

  /**
   * Starts this user's demo: stores the expiry and sets the alarm to it (or keeps an earlier one), then fills the empty
   * ledger with the sample data, all in one task. The expiry goes first, so a reset after it still removes a demo
   * whose seeding never finished. The caller removes the account through `deleteAccount` when the result is not ok.
   */
  startDemo(input: { expiresAt: number; today: string; seed: number }): Promise<SeedSampleDataResult> {
    return this.#serial(async () => {
      await this.ctx.storage.put<DemoRecord>(DEMO_KEY, { expiresAt: input.expiresAt });
      await this.#arm(await this.ctx.storage.getAlarm());
      return this.#seed(input);
    });
  }

  /**
   * Removes the demo account, in the queue, when its expiry has passed, through the same path as `deleteAccount`; a
   * running base currency change is dropped with the rest of the object's storage. Answers whether it did.
   */
  #removeExpiredDemo(): Promise<boolean> {
    return this.#serial(async () => {
      const demo = await this.ctx.storage.get<DemoRecord>(DEMO_KEY);
      if (!demo || demo.expiresAt > Date.now()) return false;
      const userId = this.#userId();
      try {
        const [row] = await getDb(this.env.DB)
          .select({ email: schema.user.email })
          .from(schema.user)
          .where(eq(schema.user.id, userId));
        await this.#deleteEverything(row?.email ?? '');
      } catch (error) {
        // The account still counts toward the cap of live demos, so the removal is tried again, not dropped.
        console.error('demo removal failed', error);
        await this.ctx.storage.setAlarm(Date.now() + DEMO_REMOVAL_RETRY_MS);
        return true;
      }
      logDemo('removed', userId);
      return true;
    });
  }

  /**
   * Converts the next account of the change `id`, inside the queue. A step for a change that is no longer the record
   * (another currency or `startedAt`, or not running) writes nothing, and every storage write or alarm call comes
   * after that check in the same task. Answers `continue` when more accounts remain and the alarm is set again.
   */
  async #step(id: ChangeId): Promise<'continue' | 'stopped'> {
    const record = await this.ctx.storage.get<ChangeRecord>(CHANGE_KEY);
    if (
      !record ||
      record.state !== 'running' ||
      record.baseCurrencyCode !== id.baseCurrencyCode ||
      record.startedAt !== id.startedAt
    ) {
      return 'stopped';
    }
    const userId = this.#userId();
    const accountId = record.accountIds[record.accountsDone];

    let outcome: Awaited<ReturnType<typeof revalueAccount>>;
    try {
      outcome = accountId
        ? await revalueAccount(getDb(this.env.DB), this.env.DB, userId, accountId, record.baseCurrencyCode)
        : { status: 'done', skipped: 0 };
    } catch (error) {
      const attempts = record.attempts + 1;
      const wait = backoffFor(attempts);
      if (wait !== null) {
        await this.ctx.storage.put(CHANGE_KEY, { ...record, attempts });
        await this.#arm(Date.now() + wait);
        logChange('account_failed', userId, record, error);
      } else {
        const failed: ChangeRecord = { ...record, attempts, state: 'failed', error: 'revalue_failed' };
        await this.ctx.storage.put(CHANGE_KEY, failed);
        await this.#arm(null);
        logChange('failed', userId, failed, error);
      }
      return 'stopped';
    }

    if (outcome.status === 'dropped') {
      await this.ctx.storage.delete(CHANGE_KEY);
      await this.#arm(null);
      logChange('dropped', userId, record);
      return 'stopped';
    }

    const accountsDone = record.accountsDone + 1;
    const finished = accountsDone >= record.accountIds.length;
    const next: ChangeRecord = {
      ...record,
      accountsDone,
      skipped: record.skipped + outcome.skipped,
      attempts: 0,
      state: finished ? 'done' : 'running',
    };
    await this.ctx.storage.put(CHANGE_KEY, next);
    if (!finished) {
      await this.#arm(Date.now());
      return 'continue';
    }
    await this.#arm(null);
    logChange('done', userId, next);
    return 'stopped';
  }

  /**
   * Sets an account's credit limit, priced in the base currency that is current when the write runs, and any other
   * `fields` in the same update.
   */
  setCreditLimit(input: { accountId: string; creditLimit: string; fields?: AccountFields }): Promise<void> {
    return this.#serial(() => setCreditLimit(getDb(this.env.DB), this.#userId(), input));
  }

  /** Records the difference to a wanted balance; without `refAmount` it is priced inside the queue. */
  adjustBalance(input: Omit<WithoutUser<AdjustBalanceInput>, 'refAmount'> & { refAmount?: string }): Promise<string> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      const refAmount =
        input.refAmount ??
        (await computeRefAmount(db, {
          userId,
          currencyCode: await accountCurrency(db, userId, input.accountId),
          amount: input.amount,
          time: input.time,
        }));
      return adjustBalance(this.env.DB, { ...input, refAmount, userId });
    });
  }

  /**
   * Edits a transaction, its payee and its tags in one atomic batch. Ownership is checked and a new amount, day or
   * currency is priced here, inside the queue, unless `refAmount` is sent. A new amount is refused while the
   * transaction has splits, which add up to the old one. `isPlanned: true` on a real transaction is refused.
   */
  updateTransaction(input: WithoutUser<Omit<UpdateTransactionInput, 'price'>>): Promise<UpdateTransactionResult> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      await assertOwnCategory(db, userId, input.categoryId);
      await assertOwnPayee(db, userId, input.payeeId);
      await assertOwnTags(db, userId, input.tagIds);
      await assertKnownCurrency(db, input.originalCurrencyCode);
      if (input.amount !== undefined && (await hasSplits(db, userId, input.id)))
        return { ok: false, error: 'transaction_has_splits' };
      try {
        await updateTransaction(this.env.DB, {
          ...input,
          userId,
          price: (p) => computeRefAmount(db, { userId, ...p }),
        });
      } catch (err) {
        if (err instanceof PlannedFlipError) return { ok: false, error: 'planned_flip_not_allowed' };
        throw err;
      }
      return { ok: true };
    });
  }

  /** Sets the payee and/or replaces the tags of a transaction (transfer legs included) in one atomic batch. */
  setTransactionLabels(id: string, labels: { payeeId?: string | null; tagIds?: string[] }): Promise<void> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      await assertOwnPayee(db, userId, labels.payeeId);
      await assertOwnTags(db, userId, labels.tagIds);
      await setTransactionLabels(this.env.DB, { userId, id, ...labels });
    });
  }

  /**
   * Sets a category, a note or the stats flag on many rows. Transfer legs are skipped: a transfer is changed only
   * through its transfer, which keeps both legs in step.
   */
  bulkUpdateTransactions(input: {
    ids: string[];
    categoryId?: string | null;
    note?: string | null;
    excludeFromStats?: boolean;
  }): Promise<{ processed: number; skipped: string[] }> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      const { ids, categoryId, note, excludeFromStats } = input;
      await assertOwnCategory(db, userId, categoryId);
      const t = schema.transactions;
      const updated = await db
        .update(t)
        .set({
          ...(categoryId !== undefined && { categoryId }),
          ...(note !== undefined && { note }),
          ...(excludeFromStats !== undefined && { excludeFromStats }),
          updatedAt: new Date(),
        })
        .where(and(eq(t.userId, userId), inArray(t.id, ids), isNull(t.transferId)))
        .returning({ id: t.id });
      const done = new Set(updated.map((row) => row.id));
      return { processed: done.size, skipped: ids.filter((id) => !done.has(id)) };
    });
  }

  /** Replaces the splits of a transaction as a whole (see `replaceSplits`). */
  setSplits(transactionId: string, splits: SplitInput[]): Promise<ReplaceSplitsResult> {
    return this.#serial(() => replaceSplits(getDb(this.env.DB), this.#userId(), transactionId, splits));
  }

  /**
   * Creates an account whose opening balance and credit limit are priced in the base currency that is current when
   * the write runs. Returns the new id.
   */
  createAccount(input: CreateAccountInput): Promise<string> {
    return this.#serial(() => createAccount(getDb(this.env.DB), this.#userId(), input));
  }

  trashTransaction(id: string): Promise<void> {
    return this.#serial(() => trashTransaction(this.env.DB, { userId: this.#userId(), id }));
  }

  restoreTransaction(id: string): Promise<void> {
    return this.#serial(() => restoreTransaction(this.env.DB, { userId: this.#userId(), id }));
  }

  trashTransactions(ids: string[]) {
    return this.#serial(() => trashTransactions(this.env.DB, { userId: this.#userId(), ids }));
  }

  restoreTransactions(ids: string[]) {
    return this.#serial(() => restoreTransactions(this.env.DB, { userId: this.#userId(), ids }));
  }

  deleteTrashedTransactions(ids: string[]) {
    return this.#serial(() => deleteTrashedTransactions(this.env.DB, { userId: this.#userId(), ids }));
  }

  /** Permanently deletes this user's rows trashed before `olderThanMs`. */
  purgeTrash(olderThanMs: number): Promise<number> {
    return this.#serial(() => purgeTrash(this.env.DB, { userId: this.#userId(), olderThan: new Date(olderThanMs) }));
  }

  /**
   * Creates a transfer. Without `refAmount` the source amount is priced here, inside the queue, so it is always
   * priced in the base currency that is current when the write runs.
   */
  createTransfer(input: Omit<WithoutUser<CreateTransferInput>, 'refAmount'> & { refAmount?: string }) {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      const refAmount =
        input.refAmount ??
        (await computeRefAmount(db, {
          userId,
          currencyCode: await accountCurrency(db, userId, input.fromAccountId),
          amount: input.fromAmount,
          time: input.time,
        }));
      return createTransfer(this.env.DB, { ...input, refAmount, userId });
    });
  }

  /** Edits both legs of a transfer; a new ref amount is priced inside the queue (see `createTransfer`). */
  updateTransfer(transferId: string, patch: Omit<WithoutUser<UpdateTransferInput>, 'transferId' | 'price'>) {
    return this.#serial(() => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      return updateTransfer(this.env.DB, {
        ...patch,
        userId,
        transferId,
        price: (p) => computeRefAmount(db, { userId, ...p }),
      });
    });
  }

  /**
   * Links an existing expense and income as the legs of one transfer (see `linkTransfer`). The income leg is priced
   * here, inside the queue, in the base currency that is current when the write runs.
   */
  linkTransfer(input: { expenseId: string; incomeId: string }): Promise<{ transferId: string }> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const { convert } = await refConverter(getDb(this.env.DB), userId);
      return linkTransfer(this.env.DB, { ...input, userId, price: convert });
    });
  }

  /**
   * Turns a transfer back into an ordinary expense and income (see `unlinkTransfer`). The income is priced here,
   * inside the queue, in the base currency that is current when the write runs.
   */
  unlinkTransfer(transferId: string): Promise<{ expenseId: string; incomeId: string }> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const { convert } = await refConverter(getDb(this.env.DB), userId);
      return unlinkTransfer(this.env.DB, { userId, transferId, price: convert });
    });
  }

  /** Links a refund to its original (see `linkRefund`); in the queue, so no edit changes either side meanwhile. */
  linkRefund(input: WithoutUser<LinkRefundInput>): Promise<RefundLink> {
    return this.#serial(() => linkRefund(this.env.DB, { ...input, userId: this.#userId() }));
  }

  unlinkRefund(linkId: string): Promise<void> {
    return this.#serial(() => unlinkRefund(this.env.DB, { userId: this.#userId(), linkId }));
  }

  /** Deletes a trashed transfer for good, both legs together. */
  deleteTransfer(transferId: string): Promise<void> {
    return this.#serial(() => deleteTrashedTransfer(this.env.DB, { userId: this.#userId(), transferId }));
  }

  /** Permanently deletes the user and all their data; serialized with every other ledger write. */
  deleteAccount(email: string): Promise<void> {
    return this.#serial(() => this.#deleteEverything(email));
  }

  /** The user's rows in D1, then the object's alarm and storage (a running revalue and a demo's expiry with them). */
  async #deleteEverything(email: string): Promise<void> {
    await deleteUserData(getDb(this.env.DB), this.#userId(), email);
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /**
   * Imports many rows as one atomic batch (see `importTransactions`). Ownership of the categories, payees and tags
   * is checked and every row is priced here, inside the queue, in the base currency that is current when the write
   * runs. A row without an exchange rate refuses the whole file and writes nothing.
   *
   * With `applyAutomations`, every priced row is run through the user's automations before the file is written.
   * A payee name the import would have created is dropped when an automation gave its row another payee.
   */
  importTransactions(input: {
    rows: ImportRowInput[];
    newPayees: string[];
    newTags: string[];
    applyAutomations?: boolean;
  }): Promise<ImportResult> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      for (const categoryId of new Set(input.rows.map((row) => row.categoryId))) {
        await assertOwnCategory(db, userId, categoryId);
      }
      for (const payeeId of new Set(input.rows.map((row) => row.payeeId))) await assertOwnPayee(db, userId, payeeId);
      await assertOwnTags(
        db,
        userId,
        input.rows.flatMap((row) => row.tagIds),
      );

      const converter = await refConverter(db, userId);
      const currencies = new Map<string, string>();
      for (const { accountId } of input.rows) {
        if (!currencies.has(accountId)) currencies.set(accountId, await accountCurrency(db, userId, accountId));
      }
      const problems: { row: number; message: string }[] = [];
      const rows: ImportTransactionRow[] = [];
      for (const { row: rowNumber, ...row } of input.rows) {
        const currencyCode = currencies.get(row.accountId)!;
        const refAmount = await converter.convert({ currencyCode, amount: row.amount, time: row.time });
        if (refAmount === null) {
          problems.push({
            row: rowNumber,
            message: `no exchange rate ${currencyCode}/${converter.baseCode} on or before ${row.time.toISOString().slice(0, 10)}`,
          });
        } else rows.push({ ...row, refAmount });
      }
      if (problems.length > 0) return { ok: false, error: 'invalid_csv', problems };

      const automations = input.applyAutomations ? await loadAutomations(db, userId) : null;
      const runs: AutomationRun[] = [];
      let newPayees = input.newPayees;
      if (automations) {
        for (const [i, row] of rows.entries()) {
          const run = runAutomations(
            { ...row, currencyCode: currencies.get(row.accountId)!, excludeFromStats: false },
            automations.rules,
            automations.exists,
          );
          runs.push(run);
          if (run.firedId === null) continue;
          const { categoryId, payeeId, tagIds, note, excludeFromStats } = run.row;
          rows[i] = {
            ...row,
            categoryId,
            payeeId,
            tagIds,
            note,
            excludeFromStats,
            newPayee: payeeId === row.payeeId ? row.newPayee : null,
          };
        }
        const stillNamed = new Set(rows.flatMap((row) => (row.newPayee ? [row.newPayee.toLowerCase()] : [])));
        newPayees = newPayees.filter((name) => stillNamed.has(name.toLowerCase()));
      }

      const { batchId, ids } = await importTransactions(this.env.DB, {
        userId,
        rows,
        newPayees,
        newTags: input.newTags,
      });
      await settleAutomations(this.env.DB, userId, runs);
      return { ok: true, batchId, imported: ids.length };
    });
  }

  /**
   * Restores a validated backup into a user who has no accounts and no transactions, as one atomic batch that
   * starts with a guard on exactly that. The outcome is a result, not an error, because the cause of a D1 failure
   * does not survive the RPC boundary. The balance history of every restored account is rebuilt once afterwards.
   */
  restoreBackup(backup: ParsedBackup): Promise<RestoreResult> {
    return this.#serial(() => this.#restore(backup));
  }

  /**
   * Fills a user who has no accounts and no transactions with the sample ledger (`buildSampleBackup`) through the
   * same atomic restore, so the ledger gets all of it or nothing. The document is built inside the queue and priced
   * with the stored exchange rates, which must reach back over the whole history: without them nothing is written
   * and the result says `missing_rates`. Ids are random unless an `idSalt` is given, which makes them repeat (see
   * `seededIds`); a second ledger with the same salt in one database is refused as a `restore_conflict`.
   */
  seedSampleData(input: { today: string; seed: number; idSalt?: string }): Promise<SeedSampleDataResult> {
    return this.#serial(() => this.#seed(input));
  }

  async #seed(input: { today: string; seed: number; idSalt?: string }): Promise<SeedSampleDataResult> {
    const converter = await refConverterInBase(
      getDb(this.env.DB),
      { baseCode: SAMPLE_BASE_CURRENCY, decimals: 2 },
      ['USD', 'EUR', 'PLN'],
      { includeSample: true },
    );
    let backup: ParsedBackup;
    try {
      backup = await buildSampleBackup({
        today: input.today,
        seed: input.seed,
        newId:
          input.idSalt === undefined
            ? () => crypto.randomUUID().replaceAll('-', '')
            : seededIds(input.seed, input.idSalt),
        convert: (p) => converter.convert(p),
      });
    } catch (error) {
      if (error instanceof MissingRateError) return { ok: false, error: 'missing_rates' };
      throw error;
    }
    return this.#restore(backup);
  }

  async #restore(backup: ParsedBackup): Promise<RestoreResult> {
    const userId = this.#userId();
    try {
      await this.env.DB.batch(restoreStatements(this.env.DB, userId, backup));
    } catch (error) {
      if (isBatchAbort(error)) return { ok: false, error: 'account_not_empty' };
      const reason = String((error as { cause?: unknown })?.cause ?? error);
      if (/UNIQUE|PRIMARY KEY/.test(reason)) return { ok: false, error: 'restore_conflict' };
      if (/NOT NULL|FOREIGN KEY|CHECK|constraint/i.test(reason)) return { ok: false, error: 'invalid_backup' };
      throw error;
    }
    const accounts = backup.tables.find((table) => table.key === 'accounts')?.rows ?? [];
    for (const { id } of accounts) await rebuildBalances(this.env.DB, { accountId: id as string, userId });
    return { ok: true };
  }

  /** Updates an account's metadata (never balances or the credit limit); false when the account is not the user's. */
  updateAccountFields(accountId: string, fields: AccountFields): Promise<boolean> {
    return this.#serial(async () => {
      const a = schema.accounts;
      const updated = await getDb(this.env.DB)
        .update(a)
        .set({ ...fields, updatedAt: new Date() })
        .where(and(eq(a.id, accountId), eq(a.userId, this.#userId())))
        .returning({ id: a.id });
      return updated.length > 0;
    });
  }

  /** Deletes an account that has no transaction, trashed ones included; others are archived instead. */
  removeAccount(accountId: string): Promise<RemoveAccountResult> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      const a = schema.accounts;
      const t = schema.transactions;
      const [account] = await db
        .select({ id: a.id })
        .from(a)
        .where(and(eq(a.id, accountId), eq(a.userId, userId)));
      if (!account) return { ok: false, error: 'not_found' };

      const [{ total } = { total: 0 }] = await db
        .select({ total: count() })
        .from(t)
        .where(and(eq(t.accountId, accountId), eq(t.userId, userId)));
      if (total > 0) return { ok: false, error: 'account_has_transactions', count: total };

      await deleteAccountAndRules(this.env, userId, accountId);
      return { ok: true };
    });
  }

  /** Compare-and-set attempts and commits since this object started; equal when no retry was needed. */
  stats(): { attempts: number; writes: number } {
    return { ...ledgerStats };
  }
}
