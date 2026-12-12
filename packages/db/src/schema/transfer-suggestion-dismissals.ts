import { index, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { createdAt } from './common';
import { transactions } from './transactions';

/**
 * Pairs the user said are not a transfer, so they are never suggested again. It stores no money. A row goes with
 * either of its transactions when that one is permanently deleted.
 */
export const transferSuggestionDismissals = sqliteTable(
  'transfer_suggestion_dismissals',
  {
    userId: text('user_id').notNull(),
    expenseId: text('expense_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    incomeId: text('income_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.expenseId, t.incomeId] }),
    // The primary key starts with the user, so each cascade needs an index of its own.
    index('transfer_suggestion_dismissals_expense_idx').on(t.expenseId),
    index('transfer_suggestion_dismissals_income_idx').on(t.incomeId),
  ],
);
