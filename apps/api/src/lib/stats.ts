import Big from 'big.js';
import { and, eq, gte, isNull, lt, notInArray } from 'drizzle-orm';

import { schema } from '@mt/db';

import type { Db } from './db';

/** Base-currency amounts of a split are rounded to at least this many decimals. */
const MIN_REF_DECIMALS = 2;

export interface CountedRow {
  time: Date;
  categoryId: string | null;
  type: 'income' | 'expense';
  refAmount: string;
}

interface SplitPart {
  categoryId: string | null;
  amount: string;
}

/**
 * Shares the base-currency value of a split transaction between its splits in proportion to their amounts. Every
 * part but the last is rounded, and the last takes the remainder, so the parts always add up to `refAmount`.
 */
export function allocateRefAmount(refAmount: string, amount: string, parts: SplitPart[]): string[] {
  const total = new Big(refAmount);
  const decimals = Math.max(MIN_REF_DECIMALS, refAmount.split('.')[1]?.length ?? 0);
  let allocated = new Big(0);
  return parts.map((part, index) => {
    const share =
      index === parts.length - 1
        ? total.minus(allocated)
        : total.times(part.amount).div(amount).round(decimals, Big.roundHalfUp);
    allocated = allocated.plus(share);
    return share.toFixed();
  });
}

/**
 * The transactions that count in statistics and budgets for a time range (start inclusive, end exclusive): real,
 * non-transfer money movement. Planned and trashed rows, rows marked "exclude from stats" and rows of accounts
 * marked "exclude from stats" are left out. Amounts are in the base currency. A transaction with splits is
 * returned as one row per split, each carrying the split's category and its share of the amount.
 */
export async function countedTransactions(db: Db, userId: string, start: Date, end: Date): Promise<CountedRow[]> {
  const t = schema.transactions;
  const s = schema.transactionSplits;
  const rows = await db
    .select({
      id: t.id,
      time: t.time,
      categoryId: t.categoryId,
      type: t.type,
      amount: t.amount,
      refAmount: t.refAmount,
      splitCategoryId: s.categoryId,
      splitAmount: s.amount,
      position: s.position,
      isSplit: s.id,
    })
    .from(t)
    .leftJoin(s, eq(s.transactionId, t.id))
    .where(
      and(
        eq(t.userId, userId),
        isNull(t.deletedAt),
        isNull(t.transferId),
        eq(t.isPlanned, false),
        eq(t.excludeFromStats, false),
        notInArray(
          t.accountId,
          db
            .select({ id: schema.accounts.id })
            .from(schema.accounts)
            .where(and(eq(schema.accounts.userId, userId), eq(schema.accounts.excludeFromStats, true))),
        ),
        gte(t.time, start),
        lt(t.time, end),
      ),
    );

  const result: CountedRow[] = [];
  const splitRows = new Map<string, (typeof rows)[number][]>();
  for (const row of rows) {
    if (row.isSplit === null) {
      result.push({ time: row.time, categoryId: row.categoryId, type: row.type, refAmount: row.refAmount });
    } else {
      splitRows.set(row.id, [...(splitRows.get(row.id) ?? []), row]);
    }
  }
  for (const group of splitRows.values()) {
    const ordered = [...group].sort((a, b) => a.position! - b.position!);
    const first = ordered[0]!;
    const parts = ordered.map((row) => ({ categoryId: row.splitCategoryId, amount: row.splitAmount! }));
    const shares = allocateRefAmount(first.refAmount, first.amount, parts);
    parts.forEach((part, i) =>
      result.push({ time: first.time, categoryId: part.categoryId, type: first.type, refAmount: shares[i]! }),
    );
  }
  return result;
}
