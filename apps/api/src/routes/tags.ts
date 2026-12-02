import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { validate } from '../lib/validation';

/** Keeps the `IN (...)` list and the insert within D1's bound-parameter limit. */
const MAX_TAGS_PER_TRANSACTION = 20;

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb color');
const createBody = z.object({ name: z.string().trim().min(1).max(100), color: color.optional() });
const patchBody = createBody.partial().refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' });
const setTagsBody = z.object({ tagIds: z.array(z.string().min(1)).max(MAX_TAGS_PER_TRANSACTION) });

const nameTaken = { error: 'tag_name_taken' } as const;
const isUniqueViolation = (error: unknown) => String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE');

export const tagsRoute = new Hono<AppEnv>()
  /** Every tag with the number of transactions that carry it. */
  .get('/tags', async (c) => {
    const { tags, transactionTags } = schema;
    const rows = await getDb(c.env.DB)
      .select({ id: tags.id, name: tags.name, color: tags.color, usage: count(transactionTags.transactionId) })
      .from(tags)
      .leftJoin(transactionTags, eq(transactionTags.tagId, tags.id))
      .where(eq(tags.userId, c.get('userId')))
      .groupBy(tags.id)
      .orderBy(asc(tags.name));
    return c.json(rows);
  })
  .post('/tags', validate('json', createBody), async (c) => {
    const body = c.req.valid('json');
    try {
      const [row] = await getDb(c.env.DB)
        .insert(schema.tags)
        .values({ userId: c.get('userId'), name: body.name, ...(body.color && { color: body.color }) })
        .returning();
      return c.json({ id: row!.id, name: row!.name, color: row!.color, usage: 0 }, 201);
    } catch (error) {
      if (isUniqueViolation(error)) return c.json(nameTaken, 409);
      throw error;
    }
  })
  .patch('/tags/:id', validate('json', patchBody), async (c) => {
    try {
      const [row] = await getDb(c.env.DB)
        .update(schema.tags)
        .set(c.req.valid('json'))
        .where(and(eq(schema.tags.id, c.req.param('id')), eq(schema.tags.userId, c.get('userId'))))
        .returning();
      return row ? c.json({ id: row.id, name: row.name, color: row.color }) : c.json({ error: 'NotFoundError' }, 404);
    } catch (error) {
      if (isUniqueViolation(error)) return c.json(nameTaken, 409);
      throw error;
    }
  })
  /** Deleting a tag removes it from every transaction (cascade); the transactions stay. */
  .delete('/tags/:id', async (c) => {
    const deleted = await getDb(c.env.DB)
      .delete(schema.tags)
      .where(and(eq(schema.tags.id, c.req.param('id')), eq(schema.tags.userId, c.get('userId'))))
      .returning({ id: schema.tags.id });
    return deleted.length ? c.body(null, 204) : c.json({ error: 'NotFoundError' }, 404);
  })
  /** Replaces the tags of a transaction as a whole. */
  .put('/transactions/:id/tags', validate('json', setTagsBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const transactionId = c.req.param('id');
    const tagIds = [...new Set(c.req.valid('json').tagIds)];

    const [transaction] = await db
      .select({ id: schema.transactions.id })
      .from(schema.transactions)
      .where(and(eq(schema.transactions.id, transactionId), eq(schema.transactions.userId, userId)));
    if (!transaction) return c.json({ error: 'NotFoundError' }, 404);

    const owned = tagIds.length
      ? await db
          .select({ id: schema.tags.id })
          .from(schema.tags)
          .where(and(eq(schema.tags.userId, userId), inArray(schema.tags.id, tagIds)))
      : [];
    if (owned.length !== tagIds.length) return c.json({ error: 'NotFoundError', message: 'unknown tag' }, 404);

    await db.batch([
      db.delete(schema.transactionTags).where(eq(schema.transactionTags.transactionId, transactionId)),
      ...(tagIds.length
        ? [db.insert(schema.transactionTags).values(tagIds.map((tagId) => ({ transactionId, tagId })))]
        : []),
    ]);
    return c.json({ tagIds });
  });
