import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { createdAt, id, updatedAt } from './common';
import { currencies } from './currencies';

export const ACCOUNT_CATEGORIES = [
  'general',
  'cash',
  'current-account',
  'credit-card',
  'saving',
  'bonus',
  'insurance',
  'investment',
  'loan',
  'overdraft',
  'crypto',
  'vehicle',
] as const;

export const ACCOUNT_STATUSES = ['active', 'archived'] as const;

/**
 * `userId` is the Better Auth user id (text). Balances are kept in the account's native currency
 * and mirrored in the user's base currency in the `ref*` columns, which move together with their native fields.
 */
export const accounts = sqliteTable(
  'accounts',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    category: text('category', { enum: ACCOUNT_CATEGORIES }).notNull().default('general'),
    status: text('status', { enum: ACCOUNT_STATUSES }).notNull().default('active'),
    currencyCode: text('currency_code')
      .notNull()
      .references(() => currencies.code),
    initialBalance: money('initial_balance').notNull().default('0'),
    refInitialBalance: money('ref_initial_balance').notNull().default('0'),
    currentBalance: money('current_balance').notNull().default('0'),
    refCurrentBalance: money('ref_current_balance').notNull().default('0'),
    creditLimit: money('credit_limit').notNull().default('0'),
    refCreditLimit: money('ref_credit_limit').notNull().default('0'),
    excludeFromStats: integer('exclude_from_stats', { mode: 'boolean' }).notNull().default(false),
    /** Optimistic-concurrency token, bumped by every balance write. */
    version: integer('version').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('accounts_user_idx').on(t.userId), check('accounts_version_nonnegative', sql`${t.version} >= 0`)],
);
