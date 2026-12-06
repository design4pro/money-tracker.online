import { DurableObject } from 'cloudflare:workers';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';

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
  rebuildBalances,
  purgeTrash,
  restoreTransaction,
  restoreTransactions,
  setTransactionLabels,
  setTransferTrashed,
  trashTransaction,
  trashTransactions,
  PlannedFlipError,
  updateTransaction,
  updateTransfer,
  type AdjustBalanceInput,
  type CreateTransactionInput,
  type CreateTransferInput,
  type ImportTransactionRow,
  type UpdateTransactionInput,
  type UpdateTransferInput,
} from '@mt/ledger';

import type { Bindings } from './env';
import { createAccount, type CreateAccountInput } from './lib/accounts';
import { changeBaseCurrency, type ChangeBaseCurrencyInput, type ChangeBaseCurrencyResult } from './lib/base-currency';
import { setCreditLimit, type AccountFields } from './lib/credit-limit';
import { getDb } from './lib/db';
import { assertOwnCategory, assertOwnPayee, assertOwnTags } from './lib/ownership';
import { recordOccurrences } from './lib/recurring';
import { accountCurrency, computeRefAmount, refConverter } from './lib/ref-amount';
import { restoreStatements, type ParsedBackup } from './lib/restore';
import { revalueUser, type RevalueResult } from './lib/revalue';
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
export type RestoreResult =
  | { ok: true }
  | { ok: false; error: 'account_not_empty' | 'restore_conflict' | 'invalid_backup' };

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
   */
  createTransaction(
    input: Omit<WithoutUser<CreateTransactionInput>, 'refAmount'> & { refAmount?: string },
  ): Promise<string> {
    return this.#serial(async () => {
      const userId = this.#userId();
      const db = getDb(this.env.DB);
      await assertOwnCategory(db, userId, input.categoryId);
      await assertOwnPayee(db, userId, input.payeeId);
      await assertOwnTags(db, userId, input.tagIds);
      const refAmount =
        input.refAmount ??
        (await computeRefAmount(db, {
          userId,
          currencyCode: await accountCurrency(db, userId, input.accountId),
          amount: input.amount,
          time: input.time,
        }));
      return createTransaction(this.env.DB, { ...input, refAmount, userId });
    });
  }

  setTransferTrashed(transferId: string, trashed: boolean): Promise<void> {
    return this.#serial(() => setTransferTrashed(this.env.DB, { userId: this.#userId(), transferId, trashed }));
  }

  /** Records a recurring payment's next occurrences (see `recordOccurrences`). */
  recordRecurring(ruleId: string, opts: { limit: number; through?: string }): Promise<number> {
    return this.#serial(() => recordOccurrences(this.env, this.#userId(), ruleId, opts));
  }

  /** Re-expresses every account in the current base currency; call it after the base currency changed. */
  revalue(): Promise<RevalueResult> {
    return this.#serial(() => revalueUser(getDb(this.env.DB), this.env.DB, this.#userId()));
  }

  /**
   * Saves the base currency and revalues every account as one task (see `changeBaseCurrency`); every other write
   * queues behind it. The same promise goes to `ctx.waitUntil`, so with `durable_object_io_tasks_prevent_eviction`
   * the object stays in memory until the task settles, whether or not the caller is still connected.
   */
  changeBaseCurrency(input: ChangeBaseCurrencyInput): Promise<ChangeBaseCurrencyResult> {
    const task = this.#serial(() => changeBaseCurrency(getDb(this.env.DB), this.env.DB, this.#userId(), input));
    this.ctx.waitUntil(task);
    return task;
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

  /** Deletes a trashed transfer for good, both legs together. */
  deleteTransfer(transferId: string): Promise<void> {
    return this.#serial(() => deleteTrashedTransfer(this.env.DB, { userId: this.#userId(), transferId }));
  }

  /** Permanently deletes the user and all their data; serialized with every other ledger write. */
  deleteAccount(email: string): Promise<void> {
    return this.#serial(() => deleteUserData(getDb(this.env.DB), this.#userId(), email));
  }

  /**
   * Imports many rows as one atomic batch (see `importTransactions`). Ownership of the categories, payees and tags
   * is checked and every row is priced here, inside the queue, in the base currency that is current when the write
   * runs. A row without an exchange rate refuses the whole file and writes nothing.
   */
  importTransactions(input: { rows: ImportRowInput[]; newPayees: string[]; newTags: string[] }): Promise<ImportResult> {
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

      const { batchId, ids } = await importTransactions(this.env.DB, {
        userId,
        rows,
        newPayees: input.newPayees,
        newTags: input.newTags,
      });
      return { ok: true, batchId, imported: ids.length };
    });
  }

  /**
   * Restores a validated backup into a user who has no accounts and no transactions, as one atomic batch that
   * starts with a guard on exactly that. The outcome is a result, not an error, because the cause of a D1 failure
   * does not survive the RPC boundary. The balance history of every restored account is rebuilt once afterwards.
   */
  restoreBackup(backup: ParsedBackup): Promise<RestoreResult> {
    return this.#serial(async () => {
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
    });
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

      await db.delete(a).where(and(eq(a.id, accountId), eq(a.userId, userId)));
      return { ok: true };
    });
  }

  /** Compare-and-set attempts and commits since this object started; equal when no retry was needed. */
  stats(): { attempts: number; writes: number } {
    return { ...ledgerStats };
  }
}
