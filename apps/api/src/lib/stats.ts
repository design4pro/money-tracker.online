import Big from 'big.js';
import { and, asc, eq, gte, inArray, isNull, lt, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';

import { schema } from '@mt/db';
import { allocateRefAmount, monthBounds, type ReportRange, type SplitPart } from '@mt/shared';

import type { Db } from './db';

export interface CountedRow {
  /** The transaction dated at `time`: for a row that nets a linked refund, the refund. */
  transactionId: string;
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
export function isCounted(db: Db, userId: string) {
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
  const [first] = [transaction, account]
    .flatMap((row) => (row ? [row.time] : []))
    .sort((x, y) => x.getTime() - y.getTime());
  return first ?? null;
}

const startOfDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** The days from the first of `first` to the last of `last` (both `YYYY-MM`). */
export function monthDays(first: string, last: string): ReportRange {
  const lastDay = new Date(monthBounds(last).end.getTime() - 1).toISOString().slice(0, 10);
  return { from: `${first}-01`, to: lastDay };
}

/** A counted transaction as the database holds it, with its splits (empty when it has none). */
interface CountedTransaction {
  id: string;
  time: Date;
  type: 'income' | 'expense';
  payeeId: string | null;
  tagIds: string[];
  categoryId: string | null;
  amount: string;
  refAmount: string;
  parts: SplitPart[];
}

interface RefundLinkRow {
  id: string;
  originalId: string;
  refundId: string;
  /** The share in the refund's currency; null is the whole refund. */
  amount: string | null;
}

/** Base-currency shares are rounded to at least this many decimals, as the splits' are. */
const MIN_SHARE_DECIMALS = 2;

/**
 * The counted transactions matching `where`, one entry each, in the order the database gives them. Tag ids are read
 * only with `withTags`. A transaction with splits carries them in `parts`.
 */
async function readCounted(db: Db, where: SQL | undefined, withTags: boolean): Promise<CountedTransaction[]> {
  const t = schema.transactions;
  const tt = schema.transactionTags;
  const s = schema.transactionSplits;
  const tagIds = withTags
    ? sql<string>`(SELECT json_group_array(${tt.tagId}) FROM ${tt} WHERE ${tt.transactionId} = ${t.id})`
    : sql<string>`'[]'`;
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
    .where(where);

  const byId = new Map<string, CountedTransaction>();
  const splits = new Map<string, { position: number; part: SplitPart }[]>();
  for (const row of rows) {
    if (!byId.has(row.id)) {
      const { id, time, type, payeeId, categoryId, amount, refAmount } = row;
      byId.set(id, {
        id,
        time,
        type,
        payeeId,
        tagIds: JSON.parse(row.tagIds) as string[],
        categoryId,
        amount,
        refAmount,
        parts: [],
      });
    }
    if (row.isSplit === null) continue;
    const part = { categoryId: row.splitCategoryId, amount: row.splitAmount! };
    splits.set(row.id, [...(splits.get(row.id) ?? []), { position: row.position!, part }]);
  }
  for (const [id, own] of splits) {
    byId.get(id)!.parts = own.sort((x, y) => x.position - y.position).map(({ part }) => part);
  }
  return [...byId.values()];
}

/**
 * The refund links of every original that a refund dated in `[start, end)` is linked to, with one query: the
 * subselect finds those originals in the database, so the number of bound parameters does not grow with the rows.
 */
function linksInReach(db: Db, userId: string, start: Date, end: Date) {
  const l = schema.refundLinks;
  const inRange = alias(schema.refundLinks, 'in_range');
  const refund = alias(schema.transactions, 'range_refund');
  const originals = db
    .select({ id: inRange.originalId })
    .from(inRange)
    .innerJoin(refund, and(eq(refund.id, inRange.refundId), eq(refund.userId, inRange.userId)))
    .where(and(eq(inRange.userId, userId), gte(refund.time, start), lt(refund.time, end)));
  return and(eq(l.userId, userId), inArray(l.originalId, originals));
}

/** The value of what a link takes off its original, in the base currency, before any cap. */
function linkShare(link: RefundLinkRow, refund: CountedTransaction): Big {
  const whole = new Big(refund.refAmount);
  if (link.amount === null) return whole;
  const decimals = Math.max(MIN_SHARE_DECIMALS, refund.refAmount.split('.')[1]?.length ?? 0);
  const share = whole.times(link.amount).div(refund.amount).round(decimals, Big.roundHalfUp);
  return share.gt(whole) ? whole : share;
}

/**
 * What each link takes off its original, in the order the refunds were dated (then by link id). A link counts only
 * while both of its transactions are in `counted`. The stored links are not assumed to follow the ledger's rules
 * (a restored backup is not re-checked): a link never takes more than its refund still has to give or its original
 * still has left, so the part of a refund that no original can absorb stays in the figures as it would without links.
 */
function appliedLinks(links: readonly RefundLinkRow[], counted: ReadonlyMap<string, CountedTransaction>) {
  const usable = links.flatMap((link) => {
    const original = counted.get(link.originalId);
    const refund = counted.get(link.refundId);
    return original && refund && original.id !== refund.id && original.type !== refund.type
      ? [{ link, original, refund }]
      : [];
  });
  usable.sort((a, b) => a.refund.time.getTime() - b.refund.time.getTime() || a.link.id.localeCompare(b.link.id));
  const left = new Map<string, Big>();
  const roomOf = (transaction: CountedTransaction) => {
    const room = left.get(transaction.id) ?? new Big(transaction.refAmount);
    return room.lt(0) ? new Big(0) : room;
  };
  return usable.map(({ link, original, refund }) => {
    const share = linkShare(link, refund);
    const originalRoom = roomOf(original);
    const refundRoom = roomOf(refund);
    let applied = share.gt(originalRoom) ? originalRoom : share;
    if (applied.gt(refundRoom)) applied = refundRoom;
    left.set(original.id, originalRoom.minus(applied));
    left.set(refund.id, refundRoom.minus(applied));
    return { original, refund, applied };
  });
}

/**
 * The counted transactions (`isCounted`) of a range of UTC days, both included, optionally only those of the accounts
 * in `accountIds`. Amounts are in the base currency. A transaction with splits is returned as one row per split, each
 * carrying the split's category and its share of the amount. Tag ids are read only with `withTags`.
 *
 * Linked refunds are netted here, so every statistic shows the same figures. Where both sides of a link are counted,
 * what the link takes off the original (the refund's base value, whole or its share) leaves the refund's rows and
 * comes off the original's side in the original's categories, spread over its splits pro rata, as a row dated on the
 * refund (negative, so the month of the refund is the one that falls and the original's month does not move). The
 * rest of a partly linked refund stays as it is. With `accountIds`, a link nets only when both sides are in those
 * accounts. A refund in a month with nothing to net against leaves a negative amount in that month's total of its
 * original's type; per category the callers clamp at 0.
 */
export async function countedTransactions(
  db: Db,
  userId: string,
  { from, to }: ReportRange,
  accountIds?: string[],
  { withTags = false } = {},
): Promise<CountedRow[]> {
  const t = schema.transactions;
  const l = schema.refundLinks;
  const start = startOfDay(from);
  const end = new Date(startOfDay(to).getTime() + 86_400_000);
  // One JSON parameter, so any number of ids stays under D1's bound-parameter limit.
  const inAccounts = accountIds && sql`${t.accountId} IN (SELECT value FROM json_each(${JSON.stringify(accountIds)}))`;
  const inWindow = await readCounted(
    db,
    and(isCounted(db, userId), gte(t.time, start), lt(t.time, end), inAccounts),
    withTags,
  );

  // The links of the originals the window's refunds point to, and the transactions on both sides of them.
  const links: RefundLinkRow[] =
    inWindow.length === 0
      ? []
      : await db
          .select({ id: l.id, originalId: l.originalId, refundId: l.refundId, amount: l.amount })
          .from(l)
          .where(linksInReach(db, userId, start, end));
  const counted = new Map(inWindow.map((transaction) => [transaction.id, transaction]));
  if (links.length > 0) {
    const reach = db
      .select({ id: l.id })
      .from(l)
      .where(linksInReach(db, userId, start, end));
    const linked = or(
      inArray(t.id, db.select({ id: l.originalId }).from(l).where(inArray(l.id, reach))),
      inArray(t.id, db.select({ id: l.refundId }).from(l).where(inArray(l.id, reach))),
    );
    const counterparts = await readCounted(db, and(isCounted(db, userId), linked, inAccounts), withTags);
    for (const transaction of counterparts) if (!counted.has(transaction.id)) counted.set(transaction.id, transaction);
  }

  const inRange = new Set(inWindow.map((transaction) => transaction.id));
  const result: CountedRow[] = [];
  /** One row for the transaction, or one per split with its share of `refAmount`; `negate` turns the rows into netting rows. */
  const signed = (amount: string, negate: boolean) => {
    if (!negate) return amount;
    const flipped = new Big(amount).times(-1).toFixed();
    return flipped === '-0' ? '0' : flipped;
  };
  const emit = (transaction: CountedTransaction, refAmount: string, negate = false, dated = transaction) => {
    const { type, payeeId, tagIds } = transaction;
    const { id: transactionId, time } = dated;
    if (transaction.parts.length === 0) {
      result.push({
        transactionId,
        time,
        type,
        payeeId,
        tagIds,
        categoryId: transaction.categoryId,
        refAmount: signed(refAmount, negate),
      });
      return;
    }
    const shares = allocateRefAmount(refAmount, transaction.amount, transaction.parts);
    transaction.parts.forEach((part, i) =>
      result.push({
        transactionId,
        time,
        type,
        payeeId,
        tagIds,
        categoryId: part.categoryId,
        refAmount: signed(shares[i]!, negate),
      }),
    );
  };

  // A refund dated in the window gives up what its links applied and takes it off the original, on the refund's date.
  const taken = new Map<string, Big>();
  for (const { original, refund, applied } of appliedLinks(links, counted)) {
    if (!inRange.has(refund.id) || applied.eq(0)) continue;
    taken.set(refund.id, (taken.get(refund.id) ?? new Big(0)).plus(applied));
    emit(original, applied.toFixed(), true, refund);
  }
  for (const transaction of inWindow) {
    const reduction = taken.get(transaction.id);
    if (!reduction) emit(transaction, transaction.refAmount);
    else if (new Big(transaction.refAmount).gt(reduction)) {
      emit(transaction, new Big(transaction.refAmount).minus(reduction).toFixed());
    }
  }
  return result;
}
