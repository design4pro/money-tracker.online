import { getTableColumns, inArray, sql } from 'drizzle-orm';

import { schema } from '@mt/db';

import type { Db } from './db';
import { refundMarksByTransaction } from './refund-reads';
import { CHUNK, splitsByTransaction } from './splits';

const t = schema.transactions;

/** The columns of a row of the transaction list. */
export const listRowColumns = {
  ...getTableColumns(t),
  // The currency of the transfer's other leg, read through the transfer index; null on ordinary rows. The outer
  // columns are qualified by hand: drizzle leaves them bare in a one-table select, where they would bind to `other`.
  transferCurrencyCode: sql<string | null>`(SELECT other.currency_code FROM transactions AS other
    WHERE other.transfer_id = "transactions"."transfer_id" AND other.user_id = "transactions"."user_id"
    AND other.id <> "transactions"."id" LIMIT 1)`,
  groupId: sql<string | null>`(SELECT group_id FROM transaction_group_items
    WHERE transaction_id = "transactions"."id")`,
};

/** Whether the row of the outer query on `transactions` is split. */
export const isSplitRow = sql<number>`EXISTS (SELECT 1 FROM transaction_splits WHERE transaction_id = "transactions"."id")`;

/** Tag ids per transaction for one page of rows; the ids are looked up in chunks within D1's bound-parameter limit. */
export async function tagIdsByTransaction(db: Db, ids: string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = await db
      .select()
      .from(schema.transactionTags)
      .where(inArray(schema.transactionTags.transactionId, ids.slice(i, i + CHUNK)));
    for (const { transactionId, tagId } of rows)
      result.set(transactionId, [...(result.get(transactionId) ?? []), tagId]);
  }
  return result;
}

/** The user's rows with their tags, splits and refund marks, as the transaction list answers them. */
export async function withRowDetails<Row extends { id: string }>(db: Db, userId: string, rows: Row[]) {
  const ids = rows.map((row) => row.id);
  const tagIds = await tagIdsByTransaction(db, ids);
  const splits = await splitsByTransaction(db, ids);
  const refunds = await refundMarksByTransaction(db, userId, ids);
  return rows.map((row) => ({
    ...row,
    tagIds: tagIds.get(row.id) ?? [],
    splits: splits.get(row.id) ?? [],
    refund: refunds.get(row.id) ?? null,
  }));
}
