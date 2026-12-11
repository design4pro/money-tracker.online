import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { createdAt, id } from './common';

/** Who a transaction was paid to or received from. */
export const payees = sqliteTable(
  'payees',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('payees_user_name_idx').on(t.userId, t.name)],
);

/** Other spellings of a payee, for example the text a bank prints. Unique per user, so one alias maps to one payee. */
export const payeeAliases = sqliteTable(
  'payee_aliases',
  {
    id: id(),
    userId: text('user_id').notNull(),
    payeeId: text('payee_id')
      .notNull()
      .references(() => payees.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
  },
  (t) => [
    uniqueIndex('payee_aliases_user_alias_idx').on(t.userId, t.alias),
    index('payee_aliases_payee_idx').on(t.payeeId),
  ],
);

/**
 * Names CSV import never turns into a payee. `normalizedName` is the form names are compared in (trimmed, lower case),
 * so one name is on a user's list once.
 */
export const payeeIgnoredNames = sqliteTable(
  'payee_ignored_names',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('payee_ignored_names_user_name_idx').on(t.userId, t.normalizedName)],
);
