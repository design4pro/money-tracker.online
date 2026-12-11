import { and, eq, inArray } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NotFoundError, ValidationError } from '@mt/ledger';

import type { Db } from './db';

const d = schema.transferSuggestionDismissals;
const t = schema.transactions;

export interface TransferPair {
  expenseId: string;
  incomeId: string;
}

/**
 * Remembers that the pair is not a transfer; a pair already remembered stays as it is. Throws `NotFoundError` when
 * either transaction is unknown or another user's, and `ValidationError` unless they are an expense and an income.
 */
export async function dismissTransferPair(db: Db, userId: string, { expenseId, incomeId }: TransferPair) {
  const rows = await db
    .select({ id: t.id, type: t.type })
    .from(t)
    .where(and(eq(t.userId, userId), inArray(t.id, [expenseId, incomeId])));
  const typeOf = (id: string) => {
    const row = rows.find((found) => found.id === id);
    if (!row) throw new NotFoundError(`transaction ${id}`);
    return row.type;
  };
  const types = [typeOf(expenseId), typeOf(incomeId)];
  if (types[0] !== 'expense' || types[1] !== 'income') {
    throw new ValidationError('a transfer suggestion is one expense and one income');
  }
  await db.insert(d).values({ userId, expenseId, incomeId }).onConflictDoNothing();
}

/** Forgets that the pair is not a transfer. Nothing happens when the user never said so. */
export async function forgetDismissedPair(db: Db, userId: string, { expenseId, incomeId }: TransferPair) {
  await db.delete(d).where(and(eq(d.userId, userId), eq(d.expenseId, expenseId), eq(d.incomeId, incomeId)));
}

/** Tells whether the user has said that an expense and an income are not a transfer. */
export async function readDismissedPairs(db: Db, userId: string) {
  const rows = await db.select({ expenseId: d.expenseId, incomeId: d.incomeId }).from(d).where(eq(d.userId, userId));
  const key = (expenseId: string, incomeId: string) => JSON.stringify([expenseId, incomeId]);
  const dismissed = new Set(rows.map((row) => key(row.expenseId, row.incomeId)));
  return (expenseId: string, incomeId: string) => dismissed.has(key(expenseId, incomeId));
}
