import { drizzle } from 'drizzle-orm/d1';

import { categories } from './schema/categories';

interface DefaultCategory {
  /** Stable kebab-case id, kept in `categories.key` so a seeded category can be recognised later. */
  key: string;
  name: string;
  color: string;
  parent?: string;
}

/** Roots first: a child names its parent by `key`. */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  { key: 'food', name: 'Food & drinks', color: '#f97316' },
  { key: 'groceries', name: 'Groceries', color: '#fb923c', parent: 'food' },
  { key: 'restaurants', name: 'Restaurants', color: '#fdba74', parent: 'food' },
  { key: 'housing', name: 'Housing', color: '#0ea5e9' },
  { key: 'transport', name: 'Transport', color: '#8b5cf6' },
  { key: 'shopping', name: 'Shopping', color: '#ec4899' },
  { key: 'entertainment', name: 'Entertainment', color: '#eab308' },
  { key: 'health', name: 'Health', color: '#ef4444' },
  { key: 'income', name: 'Income', color: '#22c55e' },
  { key: 'other', name: 'Other', color: '#64748b' },
];

/** Gives a new user the starter set of categories. Run once, right after the user is created. */
export async function seedDefaultCategories(d1: D1Database, userId: string): Promise<void> {
  const ids = new Map(DEFAULT_CATEGORIES.map((c) => [c.key, crypto.randomUUID().replaceAll('-', '')]));
  await drizzle(d1)
    .insert(categories)
    .values(
      DEFAULT_CATEGORIES.map((c) => ({
        id: ids.get(c.key)!,
        userId,
        key: c.key,
        name: c.name,
        color: c.color,
        parentId: c.parent ? ids.get(c.parent)! : null,
      })),
    );
}
