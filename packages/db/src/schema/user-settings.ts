import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { createdAt } from './common';
import { currencies } from './currencies';

export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id').primaryKey(),
  baseCurrencyCode: text('base_currency_code').references(() => currencies.code),
  /** Whether balances, net worth and credit utilization subtract each account's credit limit (own funds). */
  includeCreditLimitInStats: integer('include_credit_limit_in_stats', { mode: 'boolean' }).notNull().default(false),
  /** The user's preferences as one JSON object, written key by key and read with defaults (ADR-0005). */
  preferences: text('preferences').notNull().default('{}'),
  createdAt: createdAt(),
});

/** Currencies the user chose to work with. Without any row the app offers every currency. */
export const userCurrencies = sqliteTable(
  'user_currencies',
  {
    userId: text('user_id').notNull(),
    currencyCode: text('currency_code')
      .notNull()
      .references(() => currencies.code),
  },
  (t) => [primaryKey({ columns: [t.userId, t.currencyCode] })],
);
