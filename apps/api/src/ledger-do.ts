import { DurableObject } from 'cloudflare:workers';
import { and, eq, inArray, isNull } from 'drizzle-orm';

import { schema } from '@mt/db';
import {
  adjustBalance,
  createTransaction,
  createTransfer,
  deleteTrashedTransactions,
  deleteTrashedTransfer,
  ledgerStats,
  purgeTrash,
  restoreTransaction,
  restoreTransactions,
  setTransactionLabels,
  setTransferTrashed,
  trashTransaction,
  trashTransactions,
  updateTransaction,
  updateTransfer,
  type AdjustBalanceInput,
  type CreateTransactionInput,
  type CreateTransferInput,
  type UpdateTransactionInput,
  type UpdateTransferInput,
} from '@mt/ledger';

import type { Bindings } from './env';
import { createAccount, type CreateAccountInput } from './lib/accounts';
import { setCreditLimit, type AccountFields } from './lib/credit-limit';
import { getDb } from './lib/db';
import { assertOwnCategory, assertOwnPayee, assertOwnTags } from './lib/ownership';
import { recordOccurrences } from './lib/recurring';
import { accountCurrency, computeRefAmount } from './lib/ref-amount';
import { revalueUser, type RevalueResult } from './lib/revalue';
import { hasSplits, replaceSplits, type ReplaceSplitsResult, type SplitInput } from './lib/splits';
import { deleteUserData } from './lib/user-data';

type WithoutUser<T> = Omit<T, 'userId'>;

/** A write that can be refused for a reason the endpoint reports in its own body. */
export type UpdateTransactionResult = { ok: true } | { ok: false; error: 'transaction_has_splits' };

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
   * transaction has splits, which add up to the old one.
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
      await updateTransaction(this.env.DB, {
        ...input,
        userId,
        price: (p) => computeRefAmount(db, { userId, ...p }),
      });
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

  /** Compare-and-set attempts and commits since this object started; equal when no retry was needed. */
  stats(): { attempts: number; writes: number } {
    return { ...ledgerStats };
  }
}
