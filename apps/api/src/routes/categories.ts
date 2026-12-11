import { and, asc, count, eq, exists, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { parentProblem } from '@mt/shared';

import type { AppEnv } from '../env';
import { pauseNaming, repointCategory } from '../lib/automations';
import { getDb, type Db } from '../lib/db';
import { assertOwnTags } from '../lib/ownership';
import { validate } from '../lib/validation';
import { MAX_TAGS_PER_TRANSACTION } from './tags';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb color');

const deleteQuery = z.object({
  /** A category id, or `none` to leave the transactions uncategorized. Required when the category has transactions. */
  replaceWith: z.string().optional(),
});

const createBody = z.object({
  name: z.string().trim().min(1).max(255),
  color,
  icon: z.string().max(50).nullish(),
  parentId: z.string().nullish(),
  /** The default tags, as many as a transaction takes; on edit `[]` clears them. */
  tagIds: z.array(z.string().min(1)).max(MAX_TAGS_PER_TRANSACTION).optional(),
});

const patchBody = createBody
  .partial()
  .extend({ archived: z.boolean().optional() })
  .refine((body) => Object.keys(body).length > 0, { message: 'nothing to update' });

/** Every category of the user, as the nodes the hierarchy rules work on. */
async function userCategories(db: Db, userId: string) {
  return db.select().from(schema.categories).where(eq(schema.categories.userId, userId));
}

/** Default tag ids per category of the user, or of one of their categories. */
async function defaultTagIds(db: Db, userId: string, categoryId?: string): Promise<Map<string, string[]>> {
  const { categories, categoryTags } = schema;
  const rows = await db
    .select({ categoryId: categoryTags.categoryId, tagId: categoryTags.tagId })
    .from(categoryTags)
    .innerJoin(categories, eq(categories.id, categoryTags.categoryId))
    .where(and(eq(categories.userId, userId), categoryId ? eq(categories.id, categoryId) : undefined))
    .orderBy(asc(categoryTags.tagId));
  const result = new Map<string, string[]>();
  for (const row of rows) result.set(row.categoryId, [...(result.get(row.categoryId) ?? []), row.tagId]);
  return result;
}

/** One category of the user as the routes answer it; undefined when they have no such category. */
async function categoryWithTags(db: Db, userId: string, categoryId: string) {
  const { categories } = schema;
  const [[row], tagIds] = await Promise.all([
    db
      .select()
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId))),
    defaultTagIds(db, userId, categoryId),
  ]);
  return row && { ...row, defaultTagIds: tagIds.get(categoryId) ?? [] };
}

/**
 * The insert of a category's default tags; none for an empty list. It takes only the tags and the category the user
 * still has when the batch runs, so a racing delete cannot trip a foreign key. The ids travel as one JSON parameter.
 */
function insertTags(db: Db, userId: string, categoryId: string, tagIds: string[]): BatchItem<'sqlite'>[] {
  if (tagIds.length === 0) return [];
  const { categories, categoryTags, tags } = schema;
  const rows = db
    .select({ categoryId: categories.id, tagId: tags.id })
    .from(categories)
    .innerJoin(tags, eq(tags.userId, categories.userId))
    .where(
      and(
        eq(categories.id, categoryId),
        eq(categories.userId, userId),
        sql`${tags.id} IN (SELECT value FROM json_each(${JSON.stringify(tagIds)}))`,
      ),
    );
  return [db.insert(categoryTags).select(rows)];
}

/** The delete of a category's default tags, if the category is the user's. */
function deleteTags(db: Db, userId: string, categoryId: string) {
  const { categories, categoryTags } = schema;
  const own = db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)));
  return db.delete(categoryTags).where(and(eq(categoryTags.categoryId, categoryId), exists(own)));
}

const countTransactions = async (db: Db, userId: string, categoryId: string) => {
  const t = schema.transactions;
  const [row] = await db
    .select({ n: count() })
    .from(t)
    .where(and(eq(t.userId, userId), eq(t.categoryId, categoryId)));
  return row?.n ?? 0;
};

export const categoriesRoute = new Hono<AppEnv>()
  .get('/categories', async (c) => {
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    const [rows, tagIds] = await Promise.all([
      db
        .select()
        .from(schema.categories)
        .where(eq(schema.categories.userId, userId))
        .orderBy(asc(schema.categories.name), asc(schema.categories.id)),
      defaultTagIds(db, userId),
    ]);
    return c.json(rows.map((row) => ({ ...row, defaultTagIds: tagIds.get(row.id) ?? [] })));
  })
  .post('/categories', validate('json', createBody), async (c) => {
    const body = c.req.valid('json');
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    const tagIds = [...new Set(body.tagIds)];
    await assertOwnTags(db, userId, tagIds);
    if (body.parentId) {
      const problem = parentProblem({ nodes: await userCategories(db, userId), parentId: body.parentId });
      if (problem) return c.json({ error: 'validation_error', message: problem }, 422);
    }
    const id = crypto.randomUUID().replaceAll('-', '');
    await db.batch([
      db.insert(schema.categories).values({
        id,
        userId,
        name: body.name,
        color: body.color,
        icon: body.icon ?? null,
        parentId: body.parentId ?? null,
      }),
      ...insertTags(db, userId, id, tagIds),
    ]);
    return c.json(await categoryWithTags(db, userId, id), 201);
  })
  .patch('/categories/:id', validate('json', patchBody), async (c) => {
    const userId = c.get('userId');
    const where = and(eq(schema.categories.id, c.req.param('id')), eq(schema.categories.userId, userId));
    const db = getDb(c.env.DB);
    const [existing] = await db.select().from(schema.categories).where(where);
    if (!existing) return c.json({ error: 'NotFoundError' }, 404);
    if (existing.type === 'internal')
      return c.json({ error: 'forbidden', message: 'internal categories are read-only' }, 403);
    const { tagIds: sent, ...fields } = c.req.valid('json');
    const tagIds = sent && [...new Set(sent)];
    await assertOwnTags(db, userId, tagIds);
    if (fields.parentId) {
      const problem = parentProblem({
        nodes: await userCategories(db, userId),
        parentId: fields.parentId,
        categoryId: existing.id,
      });
      if (problem) return c.json({ error: 'validation_error', message: problem }, 422);
    }
    const writes: BatchItem<'sqlite'>[] = [];
    if (Object.keys(fields).length > 0) writes.push(db.update(schema.categories).set(fields).where(where));
    if (tagIds) {
      writes.push(deleteTags(db, userId, existing.id), ...insertTags(db, userId, existing.id, tagIds));
    }
    // The body names at least one field, so there is at least one write.
    await db.batch(writes as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    const updated = await categoryWithTags(db, userId, existing.id);
    return updated ? c.json(updated) : c.json({ error: 'NotFoundError' }, 404);
  })
  .get('/categories/:id/transaction-count', async (c) => {
    const db = getDb(c.env.DB);
    const [existing] = await db
      .select()
      .from(schema.categories)
      .where(and(eq(schema.categories.id, c.req.param('id')), eq(schema.categories.userId, c.get('userId'))));
    if (!existing) return c.json({ error: 'NotFoundError' }, 404);
    return c.json({ count: await countTransactions(db, c.get('userId'), existing.id) });
  })
  .delete('/categories/:id', validate('query', deleteQuery), async (c) => {
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    const nodes = await userCategories(db, userId);
    const existing = nodes.find((n) => n.id === c.req.param('id'));
    if (!existing) return c.json({ error: 'NotFoundError' }, 404);
    if (existing.type === 'internal')
      return c.json({ error: 'forbidden', message: 'internal categories cannot be deleted' }, 403);
    if (nodes.some((n) => n.parentId === existing.id)) {
      return c.json({ error: 'category_has_children', message: 'delete or move its subcategories first' }, 409);
    }

    // `replaceWith=none` leaves the transactions without a category.
    const { replaceWith } = c.req.valid('query');
    const replacement = replaceWith && replaceWith !== 'none' ? nodes.find((n) => n.id === replaceWith) : undefined;
    if (replaceWith && replaceWith !== 'none' && (!replacement || replacement.id === existing.id)) {
      return c.json({ error: 'validation_error', message: 'unknown replacement category' }, 422);
    }
    if (replacement?.type === 'internal') {
      return c.json({ error: 'validation_error', message: 'internal categories cannot replace a category' }, 422);
    }
    const transactionCount = await countTransactions(db, userId, existing.id);
    if (transactionCount > 0 && !replaceWith) {
      return c.json(
        { error: 'category_has_transactions', message: 'reassign its transactions first', transactionCount },
        409,
      );
    }

    // One batch: the transactions, templates, automations and trackers move and the category goes away together, or
    // none of it happens. An automation follows a replacement and is paused when there is none; a tracker that follows
    // the category follows the replacement before the cascade drops the old row.
    await c.env.DB.batch([
      replacement
        ? repointCategory(c.env.DB, userId, existing.id, replacement.id)
        : pauseNaming(c.env.DB, userId, { refType: 'category', refId: existing.id, label: existing.name }),
      c.env.DB.prepare('UPDATE transaction_templates SET category_id = ? WHERE user_id = ? AND category_id = ?').bind(
        replacement?.id ?? null,
        userId,
        existing.id,
      ),
      c.env.DB.prepare('UPDATE transactions SET category_id = ? WHERE user_id = ? AND category_id = ?').bind(
        replacement?.id ?? null,
        userId,
        existing.id,
      ),
      ...(replacement
        ? [
            c.env.DB.prepare(
              `INSERT OR IGNORE INTO tracker_categories (tracker_id, category_id)
               SELECT tc.tracker_id, ? FROM tracker_categories tc JOIN trackers k ON k.id = tc.tracker_id
               WHERE k.user_id = ? AND tc.category_id = ?`,
            ).bind(replacement.id, userId, existing.id),
          ]
        : []),
      c.env.DB.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').bind(existing.id, userId),
    ]);
    return c.body(null, 204);
  });
