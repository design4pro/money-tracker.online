import { index, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { accounts } from './accounts';
import { createdAt, id } from './common';
import { currencies } from './currencies';

export const GOAL_STATUSES = ['active', 'paused', 'archived'] as const;

/** A savings target in one currency, backed by shares or fixed amounts of the user's accounts. */
export const goals = sqliteTable(
  'goals',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    currencyCode: text('currency_code')
      .notNull()
      .references(() => currencies.code),
    targetAmount: money('target_amount').notNull(),
    /** `YYYY-MM-DD`. */
    targetDate: text('target_date'),
    /** Archived goals no longer hold a share or a fixed amount of their accounts. */
    status: text('status', { enum: GOAL_STATUSES }).notNull().default('active'),
    createdAt: createdAt(),
  },
  (t) => [index('goals_user_idx').on(t.userId)],
);

/** How one account backs a goal: exactly one of `sharePercent` and `fixedAmount` is set. */
export const goalAccounts = sqliteTable(
  'goal_accounts',
  {
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    /** Percent of the balance left after fixed amounts, 0 < x <= 100, two decimals. */
    sharePercent: text('share_percent'),
    fixedAmount: money('fixed_amount'),
  },
  (t) => [primaryKey({ columns: [t.goalId, t.accountId] }), index('goal_accounts_account_idx').on(t.accountId)],
);
