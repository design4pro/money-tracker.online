import { and, desc, eq, gte, inArray, isNull, lte, not } from 'drizzle-orm';

import { schema } from '@mt/db';
import { linkRefusal, type LinkSide } from '@mt/ledger';
import {
  isTransferAmountMatch,
  transferCandidateOrder,
  transferConfidence,
  transferDateWindow,
  TRANSFER_MATCHES_PER_EXPENSE,
  TRANSFER_MIN_CONFIDENCE,
} from '@mt/shared';

import type { Db } from './db';
import { isRefundLinkedRow } from './refund-reads';
import { CHUNK } from './splits';
import { isSplitRow, listRowColumns, withRowDetails } from './transaction-rows';
import { readDismissalCheck } from './transfer-dismissals';

const t = schema.transactions;

/** A chunk of ids, leaving one of D1's bound parameters for the user id. */
const IDS_PER_QUERY = CHUNK - 1;

/** The user's expenses or incomes of a time range that can be a leg of a new transfer, newest first. */
async function readFreeLegs(db: Db, userId: string, type: 'expense' | 'income', from: Date, to: Date) {
  const rows = await db
    .select({
      id: t.id,
      type: t.type,
      accountId: t.accountId,
      currencyCode: t.currencyCode,
      refAmount: t.refAmount,
      time: t.time,
    })
    .from(t)
    .where(
      and(
        eq(t.userId, userId),
        eq(t.type, type),
        gte(t.time, from),
        lte(t.time, to),
        isNull(t.deletedAt),
        eq(t.isPlanned, false),
        isNull(t.transferId),
        not(isSplitRow),
        not(isRefundLinkedRow(userId)),
      ),
    )
    .orderBy(desc(t.time), desc(t.id));
  // The query has ruled out everything about a row alone; `linkRefusal` still decides about the pair.
  return rows.map(
    (row) =>
      ({
        ...row,
        isPlanned: false,
        trashed: false,
        hasSplits: false,
        refundLinked: false,
        transferId: null,
      }) satisfies LinkSide,
  );
}

/** The user's transactions with these ids, as list rows. */
async function readListRows(db: Db, userId: string, ids: string[]) {
  const rows = [];
  for (let i = 0; i < ids.length; i += IDS_PER_QUERY) {
    rows.push(
      ...(await db
        .select(listRowColumns)
        .from(t)
        .where(and(eq(t.userId, userId), inArray(t.id, ids.slice(i, i + IDS_PER_QUERY))))),
    );
  }
  return new Map((await withRowDetails(db, userId, rows)).map((row) => [row.id, row]));
}

/**
 * The likely transfer pairs among the user's expenses dated in `[from, to]`: a page of expenses that have a match,
 * newest first, each with its matches. Every pair can be linked, and none is one the user has dismissed. Reads only.
 */
export async function scanTransferPairs(
  db: Db,
  userId: string,
  { from, to, limit, offset }: { from: Date; to: Date; limit: number; offset: number },
) {
  const expenses = await readFreeLegs(db, userId, 'expense', from, to);
  const incomes = await readFreeLegs(db, userId, 'income', transferDateWindow(from).from, transferDateWindow(to).to);

  const isDismissed = await readDismissalCheck(db, userId);

  // Both lists are newest first, so each expense's window of incomes starts no earlier in the list than the last one's.
  let first = 0;
  const found = expenses.flatMap((expense) => {
    const window = transferDateWindow(expense.time);
    while (first < incomes.length && incomes[first]!.time > window.to) first++;
    let end = first;
    while (end < incomes.length && incomes[end]!.time >= window.from) end++;
    const order = transferCandidateOrder(expense);
    const matches = incomes
      .slice(first, end)
      .filter(
        (income) =>
          !isDismissed(expense.id, income.id) &&
          isTransferAmountMatch(expense.refAmount, income.refAmount) &&
          !linkRefusal(expense, income),
      )
      .map((income) => ({ income, confidence: transferConfidence(expense, income) }))
      .filter((match) => match.confidence >= TRANSFER_MIN_CONFIDENCE)
      // Equal scores fall back to the order of the recommendations.
      .sort((a, b) => b.confidence - a.confidence || order(a.income, b.income))
      .slice(0, TRANSFER_MATCHES_PER_EXPENSE)
      .map(({ income, confidence }) => ({ id: income.id, confidence }));
    return matches.length ? [{ id: expense.id, matches }] : [];
  });

  const page = found.slice(offset, offset + limit);
  const rows = await readListRows(db, userId, [
    ...new Set(page.flatMap(({ id, matches }) => [id, ...matches.map((match) => match.id)])),
  ]);
  return {
    total: found.length,
    items: page.map(({ id, matches }) => ({
      expense: rows.get(id)!,
      matches: matches.map((match) => ({ transaction: rows.get(match.id)!, confidence: match.confidence })),
    })),
  };
}
