import { index, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { categories } from './categories';
import { createdAt, id } from './common';

export const BUDGET_CARRY_MODES = ['none', 'floor', 'signed'] as const;

/**
 * A spending limit for a set of categories. Amounts are assigned per month, in the user's base currency.
 * `carry` says what of a month's leftover moves on to the next one: nothing, only a surplus (`floor`), or a
 * surplus and an overspend (`signed`).
 */
export const budgetLines = sqliteTable(
  'budget_lines',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    carry: text('carry', { enum: BUDGET_CARRY_MODES }).notNull().default('none'),
    createdAt: createdAt(),
  },
  (t) => [index('budget_lines_user_idx').on(t.userId)],
);

/** A category belongs to at most one line of a user; its subcategories follow it unless a line claims them. */
export const budgetLineCategories = sqliteTable(
  'budget_line_categories',
  {
    userId: text('user_id').notNull(),
    lineId: text('line_id')
      .notNull()
      .references(() => budgetLines.id, { onDelete: 'cascade' }),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.lineId, t.categoryId] }),
    uniqueIndex('budget_line_categories_user_category_idx').on(t.userId, t.categoryId),
  ],
);

/** The amount assigned to a line for one month (`YYYY-MM`). */
export const budgetAssignments = sqliteTable(
  'budget_assignments',
  {
    lineId: text('line_id')
      .notNull()
      .references(() => budgetLines.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    amount: money('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.lineId, t.month] })],
);
