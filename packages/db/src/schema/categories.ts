import { index, integer, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

import { createdAt, id } from './common';

export const CATEGORY_TYPES = ['custom', 'internal'] as const;

export const categories = sqliteTable(
  'categories',
  {
    id: id(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull(),
    icon: text('icon'),
    /** Stable kebab-case id of a seeded default category; null for user-created ones. */
    key: text('key'),
    /** `internal` categories cannot be edited or deleted. */
    type: text('type', { enum: CATEGORY_TYPES }).notNull().default('custom'),
    parentId: text('parent_id').references((): AnySQLiteColumn => categories.id, { onDelete: 'set null' }),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('categories_user_idx').on(t.userId)],
);
