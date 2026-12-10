import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { createdAt, id, updatedAt } from './common';
import { transactions } from './transactions';

/** A named set of transactions that belong together (a trip, a renovation). It stores no money. */
export const transactionGroups = sqliteTable(
  'transaction_groups',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('transaction_groups_user_idx').on(t.userId)],
);

/** The primary key on `transaction_id` is the rule that a transaction is in at most one group. */
export const transactionGroupItems = sqliteTable(
  'transaction_group_items',
  {
    transactionId: text('transaction_id')
      .primaryKey()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => transactionGroups.id, { onDelete: 'cascade' }),
  },
  (t) => [index('transaction_group_items_group_idx').on(t.groupId)],
);
