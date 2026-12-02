import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { categories } from './categories';
import { createdAt, id } from './common';
import { transactions } from './transactions';

/**
 * Divides one transaction between categories. The unsigned `amount`s of a transaction's splits add up to the
 * transaction's own amount, and while splits exist they replace the transaction's category in statistics and budgets.
 */
export const transactionSplits = sqliteTable(
  'transaction_splits',
  {
    id: id(),
    userId: text('user_id').notNull(),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    amount: money('amount').notNull(),
    note: text('note'),
    /** Display order and the order in which rounding is settled (the last split takes the remainder). */
    position: integer('position').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('transaction_splits_transaction_idx').on(t.transactionId),
    index('transaction_splits_category_idx').on(t.categoryId),
  ],
);
