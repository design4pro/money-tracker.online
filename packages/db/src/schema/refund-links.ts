import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { createdAt, id } from './common';
import { transactions } from './transactions';

/**
 * One transaction (the refund) gives back all or part of another (the original). Written only through the ledger,
 * which keeps the shares within both amounts. A row goes with either of its transactions when that one is
 * permanently deleted.
 */
export const refundLinks = sqliteTable(
  'refund_links',
  {
    id: id(),
    userId: text('user_id').notNull(),
    originalId: text('original_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    refundId: text('refund_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    /** The share, in the refund's currency; null is the whole refund. */
    amount: money('amount'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('refund_links_pair_idx').on(t.refundId, t.originalId),
    index('refund_links_user_idx').on(t.userId),
    index('refund_links_original_idx').on(t.originalId),
  ],
);
