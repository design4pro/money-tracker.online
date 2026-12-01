import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { accounts } from './accounts';

/** One row per account per day: the end-of-day balance in the user's base currency. `date` is YYYY-MM-DD (UTC). */
export const balances = sqliteTable(
  'balances',
  {
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    amount: money('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.date] })],
);
