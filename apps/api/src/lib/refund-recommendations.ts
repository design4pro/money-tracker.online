/**
 * Which transactions could be the other side of a refund link. The amount range and the limit follow MoneyMatter's
 * refund recommendations (AGPL-3.0, see NOTICE.md).
 */
import Big from 'big.js';
import { and, desc, eq, getTableColumns, gte, isNull, lte, ne } from 'drizzle-orm';

import { schema } from '@mt/db';
import { refundRefusal, type RefundRow, type RefundShare } from '@mt/ledger';

import type { Db } from './db';
import { addMonths } from './sample-data';
import { listRowColumns, withRowDetails } from './transaction-rows';

const t = schema.transactions;
const l = schema.refundLinks;

/** A candidate's base-currency amount is at most this far from the transaction's, either side. */
const AMOUNT_RANGE = '50';
/** A refund comes at most this many months after its original. */
const MONTHS_RANGE = 6;
const LIMIT = 5;
/** Smaller than any amount, so the rules refuse it only where they would refuse every share. */
const ANY_SHARE = '1e-30';

export type RefundRole = 'refund' | 'original';

/**
 * The instants a candidate may be dated at, in whole UTC days with both ends included: the months before a refund,
 * where its original is, or the months after an original, where its refunds are.
 */
function dateWindow(time: Date, role: RefundRole): { from: Date; to: Date } {
  const day = time.toISOString().slice(0, 10);
  const [first, last] = role === 'refund' ? [addMonths(day, -MONTHS_RANGE), day] : [day, addMonths(day, MONTHS_RANGE)];
  return { from: new Date(`${first}T00:00:00.000Z`), to: new Date(`${last}T23:59:59.999Z`) };
}

const refundRow = (row: typeof t.$inferSelect): RefundRow => ({
  id: row.id,
  type: row.type,
  amount: row.amount,
  currencyCode: row.currencyCode,
  isPlanned: row.isPlanned,
  trashed: row.deletedAt !== null,
  transferId: row.transferId,
});

/**
 * Whether the ledger's rules would take a link, of some share, between the transaction and a candidate. All the
 * user's links are read in one query, which binds no id per candidate.
 */
async function readLinkCheck(db: Db, userId: string, source: typeof t.$inferSelect, role: RefundRole) {
  const stored = await db
    .select({ originalId: l.originalId, refundId: l.refundId, amount: l.amount, refund: getTableColumns(t) })
    .from(l)
    .innerJoin(t, and(eq(t.id, l.refundId), eq(t.userId, l.userId)))
    .where(eq(l.userId, userId));
  // The rules read both sides and the refund of every stored link to the same original.
  const rows = new Map(stored.map((link) => [link.refundId, refundRow(link.refund)]));
  rows.set(source.id, refundRow(source));

  return (candidate: typeof t.$inferSelect) => {
    const [original, refund] = role === 'refund' ? [candidate, source] : [source, candidate];
    const share: RefundShare = { originalId: original.id, refundId: refund.id, amount: ANY_SHARE };
    const sides = [original.id, refund.id];
    rows.set(candidate.id, refundRow(candidate));
    const touching = stored.filter((link) => sides.includes(link.originalId) || sides.includes(link.refundId));
    return !refundRefusal(share, rows, touching);
  };
}

/**
 * The user's transactions that could be linked to this one as the other side of a refund, as list rows: the closest
 * base amount first, then the newest. `role` is what this transaction would be in the link. Empty for an unknown
 * transaction, another user's, or one that cannot take another link in that role.
 */
export async function recommendRefundCounterparts(db: Db, userId: string, transactionId: string, role: RefundRole) {
  const [source] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, transactionId), eq(t.userId, userId)));
  if (!source) return [];

  const window = dateWindow(source.time, role);
  const nearby = await db
    .select(listRowColumns)
    .from(t)
    .where(
      and(
        eq(t.userId, userId),
        ne(t.type, source.type),
        eq(t.isPlanned, false),
        isNull(t.deletedAt),
        isNull(t.transferId),
        gte(t.time, window.from),
        lte(t.time, window.to),
      ),
    )
    .orderBy(desc(t.time), desc(t.id));

  const gap = (row: { refAmount: string }) => new Big(row.refAmount).minus(source.refAmount).abs();
  const canLink = await readLinkCheck(db, userId, source, role);
  const best = nearby
    .filter((row) => gap(row).lte(AMOUNT_RANGE) && canLink(row))
    // The sort keeps the query's order, newest first, between equally close amounts.
    .sort((a, b) => gap(a).cmp(gap(b)))
    .slice(0, LIMIT);

  return withRowDetails(db, userId, best);
}
