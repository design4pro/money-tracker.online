import { index, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { money } from '../money';
import { accounts } from './accounts';
import { categories } from './categories';
import { createdAt, id, updatedAt } from './common';
import { payees } from './payees';
import { tags } from './tags';
import { TRANSACTION_TYPES } from './transactions';

/**
 * Saved field values that fill the New transaction form. A copy: no column anywhere points from a transaction to a
 * template, so changing or deleting one never touches a past transaction. `amount` is unsigned, in the currency of
 * `accountId`, and is null whenever the account is.
 */
export const transactionTemplates = sqliteTable(
  'transaction_templates',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
    accountId: text('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    amount: money('amount'),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    payeeId: text('payee_id').references(() => payees.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('transaction_templates_user_name_idx').on(t.userId, t.name),
    index('transaction_templates_user_idx').on(t.userId),
  ],
);

export const transactionTemplateTags = sqliteTable(
  'transaction_template_tags',
  {
    templateId: text('template_id')
      .notNull()
      .references(() => transactionTemplates.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.templateId, t.tagId] }), index('transaction_template_tags_tag_idx').on(t.tagId)],
);
