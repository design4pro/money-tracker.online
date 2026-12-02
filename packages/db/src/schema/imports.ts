import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { createdAt, id } from './common';
import { transactions } from './transactions';

/** One file import. Its transactions are listed in `importBatchTransactions` so the whole import can be undone. */
export const importBatches = sqliteTable(
  'import_batches',
  {
    id: id(),
    userId: text('user_id').notNull(),
    rowCount: integer('row_count').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('import_batches_user_idx').on(t.userId)],
);

export const importBatchTransactions = sqliteTable(
  'import_batch_transactions',
  {
    batchId: text('batch_id')
      .notNull()
      .references(() => importBatches.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.batchId, t.transactionId] })],
);
