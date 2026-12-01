import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { validate } from '../lib/validation';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb color');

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
      const [parent] = await db
        .select()
        .from(schema.categories)
        .where(and(eq(schema.categories.id, body.parentId), eq(schema.categories.userId, userId)));
      if (!parent) return c.json({ error: 'validation_error', message: 'unknown parent category' }, 422);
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
    const [updated] = await db.update(schema.categories).set(c.req.valid('json')).where(where).returning();
    return c.json(updated);
  })
  .delete('/categories/:id', async (c) => {
    const where = and(eq(schema.categories.id, c.req.param('id')), eq(schema.categories.userId, c.get('userId')));
    const db = getDb(c.env.DB);
    const [existing] = await db.select().from(schema.categories).where(where);
    if (!existing) return c.json({ error: 'NotFoundError' }, 404);
    if (existing.type === 'internal')
      return c.json({ error: 'forbidden', message: 'internal categories cannot be deleted' }, 403);
    // Foreign keys null the category of its transactions and the parent of its children.
    await db.delete(schema.categories).where(where);
    return c.body(null, 204);
  });
