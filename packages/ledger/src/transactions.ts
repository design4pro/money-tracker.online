import Big from 'big.js';

import { positiveAmount, signedAmount, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { withCas } from './cas';
import { NotFoundError, ValidationError } from './errors';

export interface CreateTransactionInput {
  userId: string;
  accountId: string;
  type: TransactionType;
  /** Unsigned, in the account's currency. */
  amount: string;
  /** Unsigned, the same amount in the user's base currency. */
  refAmount: string;
  time: Date;
  categoryId?: string | null;
  note?: string | null;
  isPlanned?: boolean;
}

export interface UpdateTransactionInput {
  userId: string;
  id: string;
  /** Only the given fields change. The account of a transaction cannot be changed. */
  type?: TransactionType;
  amount?: string;
  refAmount?: string;
  time?: Date;
  categoryId?: string | null;
  note?: string | null;
  isPlanned?: boolean;
}

interface TransactionRow {
  account_id: string;
  type: TransactionType;
  amount: string;
  ref_amount: string;
  is_planned: number;
  deleted_at: number | null;
  transfer_id: string | null;
  category_id: string | null;
  time: number;
  note: string | null;
}

/**
 * Creates a transaction. A real row moves the account balances in the same atomic batch as the insert;
 * a planned row only inserts. Returns the new transaction id.
 */
export async function createTransaction(db: D1Database, input: CreateTransactionInput): Promise<string> {
  const amount = positiveAmount(input.amount, 'amount');
  const refAmount = positiveAmount(input.refAmount, 'refAmount');
  const id = crypto.randomUUID().replaceAll('-', '');
  const planned = input.isPlanned ? 1 : 0;

  await withCas(db, {
    accountId: input.accountId,
    userId: input.userId,
    plan: (account) => ({
      delta: planned ? new Big(0) : signedAmount(input.type, amount),
      refDelta: planned ? new Big(0) : signedAmount(input.type, refAmount),
      followUps: [
        db
          .prepare(
            `INSERT INTO transactions
               (id, user_id, account_id, category_id, currency_code, amount, ref_amount, type, time, note, is_planned)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`,
          )
          .bind(
            id,
            input.userId,
            input.accountId,
            input.categoryId ?? null,
            account.currencyCode,
            amount,
            refAmount,
            input.type,
            input.time.getTime(),
            input.note ?? null,
            planned,
          ),
      ],
    }),
  });

  if (!planned) await rebuildBalances(db, { accountId: input.accountId, userId: input.userId });
  return id;
}

async function readTransaction(db: D1Database, id: string, userId: string): Promise<TransactionRow> {
  const row = await db
    .prepare(
      `SELECT account_id, type, amount, ref_amount, is_planned, deleted_at, transfer_id, category_id, time, note
       FROM transactions WHERE id = ? AND user_id = ?`,
    )
    .bind(id, userId)
    .first<TransactionRow>();
  if (!row) throw new NotFoundError(`transaction ${id}`);
  if (row.transfer_id) throw new ValidationError('transfer legs must be changed through their transfer');
  return row;
}

/** Soft delete (trash): withdraws a real row from the balances. Idempotent. */
export async function trashTransaction(db: D1Database, p: { userId: string; id: string }): Promise<void> {
  const tx = await readTransaction(db, p.id, p.userId);
  if (tx.deleted_at !== null) return;
  const moves = tx.is_planned === 0;

  await withCas(db, {
    accountId: tx.account_id,
    userId: p.userId,
    plan: () => ({
      delta: moves ? signedAmount(tx.type, tx.amount).times(-1) : new Big(0),
      refDelta: moves ? signedAmount(tx.type, tx.ref_amount).times(-1) : new Big(0),
      followUps: [
        db
          .prepare(
            `UPDATE transactions SET deleted_at = unixepoch('subsec') * 1000, updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND changes() = 1`,
          )
          .bind(p.id, p.userId),
      ],
    }),
  });
  if (moves) await rebuildBalances(db, { accountId: tx.account_id, userId: p.userId });
}

/** Restores a trashed row: a real row counts again. Idempotent. */
export async function restoreTransaction(db: D1Database, p: { userId: string; id: string }): Promise<void> {
  const tx = await readTransaction(db, p.id, p.userId);
  if (tx.deleted_at === null) return;
  const moves = tx.is_planned === 0;

  await withCas(db, {
    accountId: tx.account_id,
    userId: p.userId,
    plan: () => ({
      delta: moves ? signedAmount(tx.type, tx.amount) : new Big(0),
      refDelta: moves ? signedAmount(tx.type, tx.ref_amount) : new Big(0),
      followUps: [
        db
          .prepare(
            `UPDATE transactions SET deleted_at = NULL, updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL AND changes() = 1`,
          )
          .bind(p.id, p.userId),
      ],
    }),
  });
  if (moves) await rebuildBalances(db, { accountId: tx.account_id, userId: p.userId });
}

/**
 * Edits a transaction. The balance moves by the difference between what the row contributed before and what it
 * contributes after: a trashed or planned row contributes nothing, so editing it only rewrites the row.
 */
export async function updateTransaction(db: D1Database, input: UpdateTransactionInput): Promise<void> {
  const old = await readTransaction(db, input.id, input.userId);
  const type = input.type ?? old.type;
  const amount = input.amount === undefined ? old.amount : positiveAmount(input.amount, 'amount');
  const refAmount = input.refAmount === undefined ? old.ref_amount : positiveAmount(input.refAmount, 'refAmount');
  const planned = input.isPlanned === undefined ? old.is_planned : input.isPlanned ? 1 : 0;
  const trashed = old.deleted_at !== null;

  const contributes = (isPlanned: number) => !trashed && isPlanned === 0;
  const effect = (t: TransactionType, value: string, isPlanned: number) =>
    contributes(isPlanned) ? signedAmount(t, value) : new Big(0);

  await withCas(db, {
    accountId: old.account_id,
    userId: input.userId,
    plan: () => ({
      delta: effect(type, amount, planned).minus(effect(old.type, old.amount, old.is_planned)),
      refDelta: effect(type, refAmount, planned).minus(effect(old.type, old.ref_amount, old.is_planned)),
      followUps: [
        db
          .prepare(
            `UPDATE transactions
             SET type = ?, amount = ?, ref_amount = ?, time = ?, category_id = ?, note = ?, is_planned = ?,
                 updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND is_planned = ? AND (deleted_at IS NOT NULL) = ? AND changes() = 1`,
          )
          .bind(
            type,
            amount,
            refAmount,
            input.time?.getTime() ?? old.time,
            input.categoryId === undefined ? old.category_id : input.categoryId,
            input.note === undefined ? old.note : input.note,
            planned,
            input.id,
            input.userId,
            old.is_planned,
            trashed ? 1 : 0,
          ),
      ],
    }),
  });
  if (contributes(old.is_planned) || contributes(planned)) {
    await rebuildBalances(db, { accountId: old.account_id, userId: input.userId });
  }
}
