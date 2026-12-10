import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { DEFAULT_RECURRING_KIND, RECURRENCE_UNITS, RECURRING_KINDS } from '@mt/shared';

import { money } from '../money';
import { accounts } from './accounts';
import { categories } from './categories';
import { createdAt, id } from './common';
import { currencies } from './currencies';
import { TRANSACTION_TYPES } from './transactions';

export const RECURRING_STATUSES = ['active', 'paused'] as const;

/**
 * A payment that repeats: every `interval` `unit`s from `startDate`. `nextDate` is the next occurrence that has not
 * been recorded or skipped yet, and is null once the rule has run past `endDate`.
 */
export const recurringPayments = sqliteTable(
  'recurring_payments',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
    kind: text('kind', { enum: RECURRING_KINDS }).notNull().default(DEFAULT_RECURRING_KIND),
    /** Unsigned, in `currencyCode`. An estimate when `variableAmount` is true. */
    amount: money('amount').notNull(),
    /** Null means the account's currency. */
    currencyCode: text('currency_code').references(() => currencies.code),
    variableAmount: integer('variable_amount', { mode: 'boolean' }).notNull().default(false),
    note: text('note'),
    unit: text('unit', { enum: RECURRENCE_UNITS }).notNull(),
    interval: integer('interval').notNull().default(1),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    nextDate: text('next_date'),
    /** Recorded by the daily job once due; otherwise the user records each occurrence. */
    autoRecord: integer('auto_record', { mode: 'boolean' }).notNull().default(false),
    status: text('status', { enum: RECURRING_STATUSES }).notNull().default('active'),
    createdAt: createdAt(),
  },
  (t) => [index('recurring_user_idx').on(t.userId), index('recurring_due_idx').on(t.status, t.autoRecord, t.nextDate)],
);
