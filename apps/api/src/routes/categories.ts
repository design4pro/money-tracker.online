import { and, asc, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { parentProblem } from '@mt/shared';

import type { AppEnv } from '../env';
import { pauseNaming, repointCategory } from '../lib/automations';
import { getDb, type Db } from '../lib/db';
import { validate } from '../lib/validation';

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
});

const patchBody = createBody
  .partial()
  .extend({ archived: z.boolean().optional() })
  .refine((body) => Object.keys(body).length > 0, { message: 'nothing to update' });

/** Every category of the user, as the nodes the hierarchy rules work on. */
async function userCategories(db: Db, userId: string) {
  return db.select().from(schema.categories).where(eq(schema.categories.userId, userId));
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
    const rows = await getDb(c.env.DB)
      .select()
      .from(schema.categories)
      .where(eq(schema.categories.userId, c.get('userId')))
      .orderBy(asc(schema.categories.name), asc(schema.categories.id));
    return c.json(rows);
  })
  .post('/categories', validate('json', createBody), async (c) => {
    const body = c.req.valid('json');
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    if (body.parentId) {
      const problem = parentProblem({ nodes: await userCategories(db, userId), parentId: body.parentId });
      if (problem) return c.json({ error: 'validation_error', message: problem }, 422);
    }
    const [created] = await db
      .insert(schema.categories)
      .values({ userId, name: body.name, color: body.color, icon: body.icon ?? null, parentId: body.parentId ?? null })
      .returning();
    return c.json(created, 201);
  })
  .patch('/categories/:id', validate('json', patchBody), async (c) => {
    const where = and(eq(schema.categories.id, c.req.param('id')), eq(schema.categories.userId, c.get('userId')));
    const db = getDb(c.env.DB);
    const [existing] = await db.select().from(schema.categories).where(where);
    if (!existing) return c.json({ error: 'NotFoundError' }, 404);
    if (existing.type === 'internal')
      return c.json({ error: 'forbidden', message: 'internal categories are read-only' }, 403);
    const body = c.req.valid('json');
    if (body.parentId) {
      const problem = parentProblem({
        nodes: await userCategories(db, c.get('userId')),
        parentId: body.parentId,
        categoryId: existing.id,
      });
      if (problem) return c.json({ error: 'validation_error', message: problem }, 422);
    }
    const [updated] = await db.update(schema.categories).set(body).where(where).returning();
    return c.json(updated);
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
