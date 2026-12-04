import { DurableObject } from 'cloudflare:workers';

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
import { setCreditLimit, type AccountFields } from './lib/credit-limit';
import { getDb } from './lib/db';
import { recordOccurrences } from './lib/recurring';
import { accountCurrency, computeRefAmount } from './lib/ref-amount';
import { revalueUser, type RevalueResult } from './lib/revalue';
import { deleteUserData } from './lib/user-data';

type WithoutUser<T> = Omit<T, 'userId'>;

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

  createTransaction(input: WithoutUser<CreateTransactionInput>): Promise<string> {
    return this.#serial(() => createTransaction(this.env.DB, { ...input, userId: this.#userId() }));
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

  adjustBalance(input: WithoutUser<AdjustBalanceInput>): Promise<string> {
    return this.#serial(() => adjustBalance(this.env.DB, { ...input, userId: this.#userId() }));
  }

  updateTransaction(input: WithoutUser<UpdateTransactionInput>): Promise<void> {
    return this.#serial(() => updateTransaction(this.env.DB, { ...input, userId: this.#userId() }));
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
