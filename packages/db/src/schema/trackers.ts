import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { categories } from './categories';
import { createdAt, id, timestamp, updatedAt } from './common';
import { currencies } from './currencies';
import { transactions } from './transactions';

/**
 * Watches spending over a date range: it either auto-adds the transactions in its categories (computed on every
 * read, never stored) or holds hand-picked ones. It stores no transaction money; the optional limit is in its own
 * currency and converts to the base currency when shown.
 */
export const trackers = sqliteTable(
  'trackers',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    autoAdd: integer('auto_add', { mode: 'boolean' }).notNull().default(false),
    /** `YYYY-MM-DD`, UTC days, both ends inclusive; null is open. */
    startDate: text('start_date'),
    endDate: text('end_date'),
    limitAmount: money('limit_amount'),
    limitCurrencyCode: text('limit_currency_code').references(() => currencies.code),
    archivedAt: timestamp('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('trackers_user_idx').on(t.userId)],
);

/** The categories an auto-add tracker follows; a subcategory counts through its parent. */
export const trackerCategories = sqliteTable(
  'tracker_categories',
  {
    trackerId: text('tracker_id')
      .notNull()
      .references(() => trackers.id, { onDelete: 'cascade' }),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.trackerId, t.categoryId] }),
    index('tracker_categories_category_idx').on(t.categoryId),
  ],
);

/**
 * A hand-picked transaction, or with `excluded` one the user removed from an auto-add tracker so auto-add never
 * brings it back.
 */
export const trackerTransactions = sqliteTable(
  'tracker_transactions',
  {
    trackerId: text('tracker_id')
      .notNull()
      .references(() => trackers.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    excluded: integer('excluded', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.trackerId, t.transactionId] }),
    index('tracker_transactions_transaction_idx').on(t.transactionId),
  ],
);
