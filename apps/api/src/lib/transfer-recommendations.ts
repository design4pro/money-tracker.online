import { and, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';

import { schema } from '@mt/db';
import { linkRefusal, type LinkSide } from '@mt/ledger';
import {
  isTransferAmountMatch,
  transferCandidateOrder,
  transferDateWindow,
  TRANSFER_RECOMMENDATIONS_LIMIT,
} from '@mt/shared';

import type { Db } from './db';
import { listRowColumns, withTagsAndSplits } from './transaction-rows';

const t = schema.transactions;

const columns = {
  ...listRowColumns,
  hasSplits: sql<number>`EXISTS (SELECT 1 FROM transaction_splits WHERE transaction_id = "transactions"."id")`,
};

const linkSide = (row: typeof t.$inferSelect & { hasSplits: number }): LinkSide => ({
  id: row.id,
  type: row.type,
  accountId: row.accountId,
  isPlanned: row.isPlanned,
  trashed: row.deletedAt !== null,
  hasSplits: row.hasSplits !== 0,
  transferId: row.transferId,
});

/**
 * The user's transactions that could be the other leg of a transfer with this one, best first, as list rows. Each one
 * can be linked with it. Empty for an unknown transaction, another user's, or one that cannot be a leg itself.
 */
export async function recommendTransferLegs(db: Db, userId: string, transactionId: string) {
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

  const best = nearby
    .filter((row) => {
      const [expense, income] = source.type === 'expense' ? [source, row] : [row, source];
      return (
        !linkRefusal(linkSide(expense), linkSide(income)) && isTransferAmountMatch(source.refAmount, row.refAmount)
      );
    })
    .sort(transferCandidateOrder(source))
    .slice(0, TRANSFER_RECOMMENDATIONS_LIMIT);

  // `hasSplits` only feeds the link check; a list row does not carry it.
  return withTagsAndSplits(
    db,
    best.map((row) => ({ ...row, hasSplits: undefined })),
  );
}
