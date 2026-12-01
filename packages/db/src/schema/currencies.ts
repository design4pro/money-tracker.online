import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { money } from '../money';

export const currencies = sqliteTable('currencies', {
  /** ISO 4217 code, or a custom code up to 10 characters. */
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  /** Number of fractional digits money in this currency is rounded to. */
  decimals: integer('decimals').notNull().default(2),
  isCrypto: integer('is_crypto', { mode: 'boolean' }).notNull().default(false),
});

/** One quote per day: 1 `baseCode` = `rate` `quoteCode`. `date` is an ISO day (YYYY-MM-DD, UTC). */
export const exchangeRates = sqliteTable(
  'exchange_rates',
  {
    baseCode: text('base_code')
      .notNull()
      .references(() => currencies.code),
    quoteCode: text('quote_code')
      .notNull()
      .references(() => currencies.code),
    date: text('date').notNull(),
    rate: money('rate').notNull(),
    provider: text('provider').notNull().default('unknown'),
  },
  (t) => [primaryKey({ columns: [t.baseCode, t.quoteCode, t.date] }), index('exchange_rates_date_idx').on(t.date)],
);
