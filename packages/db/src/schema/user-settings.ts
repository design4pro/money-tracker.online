import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { createdAt } from './common';
import { currencies } from './currencies';

export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id').primaryKey(),
  baseCurrencyCode: text('base_currency_code').references(() => currencies.code),
  createdAt: createdAt(),
});
