import { index, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { categories } from './categories';
import { createdAt, id } from './common';
import { transactions } from './transactions';

/** A free-form label a user puts on transactions, independent of the category tree. */
export const tags = sqliteTable(
  'tags',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#6b7280'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('tags_user_name_idx').on(t.userId, t.name), index('tags_user_idx').on(t.userId)],
);

export const transactionTags = sqliteTable(
  'transaction_tags',
  {
    transactionId: text('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.transactionId, t.tagId] }), index('transaction_tags_tag_idx').on(t.tagId)],
);

/** The default tags of a category. */
export const categoryTags = sqliteTable(
  'category_tags',
  {
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.categoryId, t.tagId] }), index('category_tags_tag_idx').on(t.tagId)],
);
