import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { accounts } from './accounts';
import { categories } from './categories';
import { createdAt, id, timestamp, updatedAt } from './common';
import { currencies } from './currencies';
import { payees } from './payees';

export const TRANSACTION_TYPES = ['income', 'expense'] as const;

export const PAYMENT_TYPES = [
  'bankTransfer',
  'voucher',
  'webPayment',
  'cash',
  'mobilePayment',
  'creditCard',
  'debitCard',
] as const;

export const TRANSFER_NATURES = [
  'not_transfer',
  'transfer_between_user_accounts',
  'transfer_out_wallet',
  'transfer_to_portfolio',
  'transfer_to_venture',
  'transfer_to_loan',
] as const;

/**
 * A row moves its account balance only while it is real: `isPlanned = false` and `deletedAt IS NULL`.
 * `amount` is unsigned and `type` gives its direction; `refAmount` is the base-currency mirror.
 */
export const transactions = sqliteTable(
  'transactions',
  {
    id: id(),
    userId: text('user_id').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    payeeId: text('payee_id').references(() => payees.id, { onDelete: 'set null' }),
    currencyCode: text('currency_code')
      .notNull()
      .references(() => currencies.code),
    amount: money('amount').notNull(),
    refAmount: money('ref_amount').notNull(),
    /**
     * What was actually paid, when that was in another currency than the account's. Both or neither; metadata only,
     * so it never moves a balance or counts in a statistic.
     */
    originalAmount: money('original_amount'),
    originalCurrencyCode: text('original_currency_code').references(() => currencies.code),
    type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
    paymentType: text('payment_type', { enum: PAYMENT_TYPES }).notNull().default('creditCard'),
    transferNature: text('transfer_nature', { enum: TRANSFER_NATURES }).notNull().default('not_transfer'),
    /** Shared by the two legs of a transfer. */
    transferId: text('transfer_id'),
    /** Set on a transaction recorded from a recurring payment; with `occurrenceDate` it can exist only once. */
    recurringId: text('recurring_id'),
    occurrenceDate: text('occurrence_date'),
    time: timestamp('time').notNull(),
    note: text('note'),
    isPlanned: integer('is_planned', { mode: 'boolean' }).notNull().default(false),
    excludeFromStats: integer('exclude_from_stats', { mode: 'boolean' }).notNull().default(false),
    /** Soft delete (trash). Trashed rows count again only after a restore. */
    deletedAt: timestamp('deleted_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('transactions_user_time_idx').on(t.userId, t.time),
    index('transactions_account_time_idx').on(t.accountId, t.time),
    index('transactions_transfer_idx').on(t.transferId),
    index('transactions_category_idx').on(t.categoryId),
    index('transactions_payee_idx').on(t.payeeId),
    uniqueIndex('transactions_occurrence_idx').on(t.recurringId, t.occurrenceDate),
    check('transactions_original_pair_check', sql`(${t.originalAmount} IS NULL) = (${t.originalCurrencyCode} IS NULL)`),
  ],
);
