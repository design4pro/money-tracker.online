import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { createdAt, id, timestamp, updatedAt } from './common';

/**
 * A rule for new transactions (see `AutomationConditions` and `AutomationAction` in `@mt/shared`). `conditions`,
 * `actions` and `paused_reason` are JSON text. They name categories, tags, payees and accounts by id, and no foreign
 * key can point at four kinds of rows, so the delete paths of those records pause or repoint the automations that
 * name them, and a run checks the references again. `position` orders the run; a delete leaves a gap and two rows may
 * share a position, so ties break by id.
 */
export const transactionAutomations = sqliteTable(
  'transaction_automations',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    isEnabled: integer('is_enabled', { mode: 'boolean' }).notNull().default(true),
    position: integer('position').notNull(),
    conditions: text('conditions').notNull(),
    actions: text('actions').notNull(),
    matchCount: integer('match_count').notNull().default(0),
    lastMatchedAt: timestamp('last_matched_at'),
    pausedReason: text('paused_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('transaction_automations_user_position_idx').on(t.userId, t.position),
    check('transaction_automations_position_check', sql`${t.position} >= 0`),
    check('transaction_automations_match_count_check', sql`${t.matchCount} >= 0`),
  ],
);
