import Big from 'big.js';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';

import { normalizeMoney, schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';
import type { RefundMarkDto, TransactionRefundLinkDto } from '@mt/shared';

import type { Db } from './db';
import { CHUNK } from './splits';

const t = schema.transactions;
const l = schema.refundLinks;

/** Each chunk of ids is bound twice, leaving one of D1's bound parameters for the user id. */
const IDS_PER_QUERY = Math.floor((CHUNK - 1) / 2);

/** Selects, for the user's `transactions` rows, whether a row is on either side of a refund link. */
export const isRefundLinkedRow = (userId: string) =>
  sql<number>`"transactions"."id" IN (SELECT original_id FROM refund_links WHERE user_id = ${userId}
    UNION ALL SELECT refund_id FROM refund_links WHERE user_id = ${userId})`;

/**
 * The refund mark of each of these transactions that has a link; one query per chunk of ids. The stored links are not
 * assumed to follow the ledger's rules (a restored backup is not re-checked): a transaction on both sides is marked
 * as refunded, and the sum is not capped.
 */
export async function refundMarksByTransaction(
  db: Db,
  userId: string,
  ids: string[],
): Promise<Map<string, RefundMarkDto>> {
  const original = alias(t, 'original');
  const refund = alias(t, 'refund');
  const refunds = new Set<string>();
  const refunded = new Map<string, Big>();
  for (let i = 0; i < ids.length; i += IDS_PER_QUERY) {
    const chunk = ids.slice(i, i + IDS_PER_QUERY);
    const inChunk = new Set(chunk);
    const links = await db
      .select({
        originalId: l.originalId,
        refundId: l.refundId,
        share: l.amount,
        refundAmount: refund.amount,
        refundCurrency: refund.currencyCode,
        originalCurrency: original.currencyCode,
      })
      .from(l)
      .innerJoin(original, and(eq(original.id, l.originalId), eq(original.userId, l.userId)))
      .innerJoin(refund, and(eq(refund.id, l.refundId), eq(refund.userId, l.userId)))
      .where(and(eq(l.userId, userId), or(inArray(l.originalId, chunk), inArray(l.refundId, chunk))));
    // A link with its two sides in different chunks is read by both, so each chunk marks only its own ids.
    for (const link of links) {
      if (inChunk.has(link.refundId)) refunds.add(link.refundId);
      if (!inChunk.has(link.originalId)) continue;
      const sum = refunded.get(link.originalId) ?? new Big(0);
      // Shares are in the refund's currency, so only those in the original's can be added up.
      const comparable = link.refundCurrency === link.originalCurrency;
      refunded.set(link.originalId, comparable ? sum.plus(link.share ?? link.refundAmount) : sum);
    }
  }
  const marks = new Map<string, RefundMarkDto>();
  for (const id of refunds) marks.set(id, { role: 'refund' });
  for (const [id, sum] of refunded) marks.set(id, { role: 'refunded', refundedAmount: normalizeMoney(sum.toFixed()) });
  return marks;
}

/**
 * The links on either side of the user's transaction, each with the transaction on the other side, newest of those
 * first. Links to a transaction in the trash are listed too.
 */
export async function readRefundLinks(db: Db, userId: string, id: string): Promise<TransactionRefundLinkDto[]> {
  const [own] = await db
    .select({ amount: t.amount })
    .from(t)
    .where(and(eq(t.id, id), eq(t.userId, userId)));
  if (!own) throw new NotFoundError(`transaction ${id}`);

  const rows = await db
    .select({
      link: { id: l.id, originalId: l.originalId, refundId: l.refundId, amount: l.amount },
      counterpart: {
        id: t.id,
        time: t.time,
        accountId: t.accountId,
        amount: t.amount,
        currencyCode: t.currencyCode,
        note: t.note,
      },
    })
    .from(l)
    .innerJoin(
      t,
      and(
        eq(t.userId, userId),
        or(and(eq(l.originalId, id), eq(t.id, l.refundId)), and(eq(l.refundId, id), eq(t.id, l.originalId))),
      ),
    )
    .where(eq(l.userId, userId))
    .orderBy(desc(t.time), desc(t.id));

  return rows.map(({ link, counterpart }) => ({
    ...link,
    // A whole link is the refund's amount, whichever side was asked about.
    share: link.amount ?? (link.refundId === id ? own.amount : counterpart.amount),
    counterpart: { ...counterpart, time: counterpart.time.toISOString() },
  }));
}
