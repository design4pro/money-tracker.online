import { and, asc, eq, gte, isNull, lt, notInArray, sql } from 'drizzle-orm';

import { schema } from '@mt/db';
import { allocateRefAmount, monthBounds, type ReportRange } from '@mt/shared';

import type { Db } from './db';

export interface CountedRow {
  time: Date;
  categoryId: string | null;
  type: 'income' | 'expense';
  refAmount: string;
  /** The payee and tags belong to the transaction, so each of its split rows carries them. */
  payeeId: string | null;
  /** Empty unless the read asks for tags (`withTags`). */
  tagIds: string[];
}

/**
 * The user's transactions that count in statistics and budgets: real, non-transfer money movement. Planned and trashed
 * rows, rows marked "exclude from stats" and rows of accounts marked "exclude from stats" are left out.
 */
function isCounted(db: Db, userId: string) {
  const t = schema.transactions;
  return and(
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
  );
}

/**
 * Where the user's statistics begin: the time of their earliest counted transaction or the creation time of their
 * earliest account counted in statistics, whichever is first; null when they have neither.
 */
export async function earliestStatisticsTime(db: Db, userId: string): Promise<Date | null> {
  const t = schema.transactions;
  const a = schema.accounts;
  const [[transaction], [account]] = await Promise.all([
    db.select({ time: t.time }).from(t).where(isCounted(db, userId)).orderBy(asc(t.time)).limit(1),
    db
      .select({ time: a.createdAt })
      .from(a)
      .where(and(eq(a.userId, userId), eq(a.excludeFromStats, false)))
      .orderBy(asc(a.createdAt))
      .limit(1),
  ]);
  const [first] = [transaction, account].flatMap((row) => (row ? [row.time] : [])).sort((x, y) => +x - +y);
  return first ?? null;
}

const startOfDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** The days from the first of `first` to the last of `last` (both `YYYY-MM`). */
export function monthDays(first: string, last: string): ReportRange {
  const lastDay = new Date(monthBounds(last).end.getTime() - 1).toISOString().slice(0, 10);
  return { from: `${first}-01`, to: lastDay };
}

/**
 * The counted transactions (`isCounted`) of a range of UTC days, both included, optionally only those of the accounts
 * in `accountIds`. Amounts are in the base currency. A transaction with splits is returned as one row per split, each
 * carrying the split's category and its share of the amount. Tag ids are read only with `withTags`.
 */
export async function countedTransactions(
  db: Db,
  userId: string,
  { from, to }: ReportRange,
  accountIds?: string[],
  { withTags = false } = {},
): Promise<CountedRow[]> {
  const t = schema.transactions;
  const tt = schema.transactionTags;
  const tagIds = withTags
    ? sql<string>`(SELECT json_group_array(${tt.tagId}) FROM ${tt} WHERE ${tt.transactionId} = ${t.id})`
    : sql<string>`'[]'`;
  const end = new Date(startOfDay(to).getTime() + 86_400_000);
  // One JSON parameter, so any number of ids stays under D1's bound-parameter limit.
  const inAccounts = accountIds && sql`${t.accountId} IN (SELECT value FROM json_each(${JSON.stringify(accountIds)}))`;
  const s = schema.transactionSplits;
  const rows = await db
    .select({
      id: t.id,
      time: t.time,
      categoryId: t.categoryId,
      payeeId: t.payeeId,
      tagIds,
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
    .where(and(isCounted(db, userId), gte(t.time, startOfDay(from)), lt(t.time, end), inAccounts));

  const result: CountedRow[] = [];
  const splitRows = new Map<string, (typeof rows)[number][]>();
  const transactionFields = ({ time, type, payeeId, tagIds }: (typeof rows)[number]) => ({
    time,
    type,
    payeeId,
    tagIds: JSON.parse(tagIds) as string[],
  });
  for (const row of rows) {
    if (row.isSplit === null) {
      result.push({ ...transactionFields(row), categoryId: row.categoryId, refAmount: row.refAmount });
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
      result.push({ ...transactionFields(first), categoryId: part.categoryId, refAmount: shares[i]! }),
    );
  }
  return result;
}
