import Big from 'big.js';
import { and, asc, eq, inArray } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';

import type { Db } from './db';

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
export const CHUNK = 100;

export interface SplitDto {
  id: string;
  categoryId: string | null;
  amount: string;
  note: string | null;
}

/** The splits of the given transactions in display order, looked up in chunks within D1's bound-parameter limit. */
export async function splitsByTransaction(db: Db, transactionIds: string[]): Promise<Map<string, SplitDto[]>> {
  const s = schema.transactionSplits;
  const result = new Map<string, SplitDto[]>();
  for (let i = 0; i < transactionIds.length; i += CHUNK) {
    const rows = await db
      .select({ id: s.id, transactionId: s.transactionId, categoryId: s.categoryId, amount: s.amount, note: s.note })
      .from(s)
      .where(inArray(s.transactionId, transactionIds.slice(i, i + CHUNK)))
      .orderBy(asc(s.position));
    for (const { transactionId, ...split } of rows) {
      result.set(transactionId, [...(result.get(transactionId) ?? []), split]);
    }
  }
  return result;
}

export async function hasSplits(db: Db, userId: string, transactionId: string): Promise<boolean> {
  const rows = await db
    .select({ id: schema.transactionSplits.id })
    .from(schema.transactionSplits)
    .where(and(eq(schema.transactionSplits.userId, userId), eq(schema.transactionSplits.transactionId, transactionId)))
    .limit(1);
  return rows.length > 0;
}

export interface SplitInput {
  categoryId?: string | null;
  amount: string;
  note?: string | null;
}

export type ReplaceSplitsResult =
  | { ok: true; splits: SplitDto[] }
  | { ok: false; error: 'transfer_not_splittable' }
  | { ok: false; error: 'splits_total_mismatch'; expected: string; actual: string };

/**
 * Replaces the splits of a transaction as a whole, in one batch. Their amounts must add up to the amount of the
 * transaction (compared as decimals) and every category must be the user's; transfers cannot be split. An unknown
 * transaction or category throws `NotFoundError`; the other refusals are returned. Must run inside the user's
 * ledger writer (`LedgerDO`), so it cannot interleave with an amount change.
 */
export async function replaceSplits(
  db: Db,
  userId: string,
  transactionId: string,
  splits: readonly SplitInput[],
): Promise<ReplaceSplitsResult> {
  const [transaction] = await db
    .select({ amount: schema.transactions.amount, transferId: schema.transactions.transferId })
    .from(schema.transactions)
    .where(and(eq(schema.transactions.id, transactionId), eq(schema.transactions.userId, userId)));
  if (!transaction) throw new NotFoundError(`transaction ${transactionId}`);
  if (transaction.transferId) return { ok: false, error: 'transfer_not_splittable' };

  if (splits.length) {
    const total = splits.reduce((sum, split) => sum.plus(split.amount), new Big(0));
    if (!total.eq(transaction.amount))
      return { ok: false, error: 'splits_total_mismatch', expected: transaction.amount, actual: total.toFixed() };

    const categoryIds = [...new Set(splits.flatMap((split) => (split.categoryId ? [split.categoryId] : [])))];
    if (categoryIds.length) {
      const owned = await db
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(and(eq(schema.categories.userId, userId), inArray(schema.categories.id, categoryIds)));
      if (owned.length !== categoryIds.length) throw new NotFoundError('category');
    }
  }

  await db.batch([
    db.delete(schema.transactionSplits).where(eq(schema.transactionSplits.transactionId, transactionId)),
    ...splits.map((split, position) =>
      db.insert(schema.transactionSplits).values({
        userId,
        transactionId,
        categoryId: split.categoryId ?? null,
        amount: split.amount,
        note: split.note ?? null,
        position,
      }),
    ),
  ]);
  return { ok: true, splits: (await splitsByTransaction(db, [transactionId])).get(transactionId) ?? [] };
}
