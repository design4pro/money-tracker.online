import { and, desc, eq, gte, lte, ne } from 'drizzle-orm';

import { schema } from '@mt/db';
import { linkRefusal, type LinkSide } from '@mt/ledger';
import {
  isTransferAmountMatch,
  transferCandidateOrder,
  transferDateWindow,
  TRANSFER_RECOMMENDATIONS_LIMIT,
} from '@mt/shared';

import type { Db } from './db';
import { isRefundLinkedRow } from './refund-reads';
import { isSplitRow, listRowColumns, withRowDetails } from './transaction-rows';
import { readDismissalCheck } from './transfer-dismissals';

const t = schema.transactions;

const linkSide = (row: typeof t.$inferSelect & { hasSplits: number; refundLinked: number }): LinkSide => ({
  id: row.id,
  type: row.type,
  accountId: row.accountId,
  isPlanned: row.isPlanned,
  trashed: row.deletedAt !== null,
  hasSplits: row.hasSplits !== 0,
  refundLinked: row.refundLinked !== 0,
  transferId: row.transferId,
});

/**
 * The user's transactions that could be the other leg of a transfer with this one, best first, as list rows. Each one
 * can be linked with it, and none the user has dismissed as its pair. Empty for an unknown transaction, another user's, or one that cannot be a leg itself.
 */
export async function recommendTransferLegs(db: Db, userId: string, transactionId: string) {
  const columns = { ...listRowColumns, hasSplits: isSplitRow, refundLinked: isRefundLinkedRow(userId) };
  const [source] = await db
    .select(columns)
    .from(t)
    .where(and(eq(t.id, transactionId), eq(t.userId, userId)));
  if (!source) return [];

  const window = transferDateWindow(source.time);
  const nearby = await db
    .select(columns)
    .from(t)
    .where(and(eq(t.userId, userId), gte(t.time, window.from), lte(t.time, window.to), ne(t.type, source.type)))
    .orderBy(desc(t.time), desc(t.id));
  const isDismissed = await readDismissalCheck(db, userId);

  const best = nearby
    .filter((row) => {
      const [expense, income] = source.type === 'expense' ? [source, row] : [row, source];
      return (
        !isDismissed(expense.id, income.id) &&
        !linkRefusal(linkSide(expense), linkSide(income)) &&
        isTransferAmountMatch(source.refAmount, row.refAmount)
      );
    })
    .sort(transferCandidateOrder(source))
    .slice(0, TRANSFER_RECOMMENDATIONS_LIMIT);

  // `hasSplits` and `refundLinked` only feed the link check; a list row does not carry them.
  return withRowDetails(
    db,
    userId,
    best.map((row) => ({ ...row, hasSplits: undefined, refundLinked: undefined })),
  );
}
