import { and, asc, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { validate } from '../lib/validation';

const MAX_ALIASES = 20;

const name = z.string().trim().min(1).max(200);
const aliases = z.array(name).max(MAX_ALIASES);
const createBody = z.object({ name, aliases: aliases.optional() });
const renameBody = z.object({ name });
const setAliasesBody = z.object({ aliases });
const setPayeeBody = z.object({ payeeId: z.string().min(1).nullable() });

const nameTaken = { error: 'payee_name_taken' } as const;
const aliasTaken = { error: 'payee_alias_taken' } as const;
const isUniqueViolation = (error: unknown) => String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE');

export const payeesRoute = new Hono<AppEnv>()
  /** Every payee with its aliases and the number of transactions that name it. */
  .get('/payees', async (c) => {
    const { payees, payeeAliases, transactions } = schema;
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const [rows, aliasRows] = await Promise.all([
      db
        .select({ id: payees.id, name: payees.name, usage: count(transactions.id) })
        .from(payees)
        .leftJoin(transactions, eq(transactions.payeeId, payees.id))
        .where(eq(payees.userId, userId))
        .groupBy(payees.id)
        .orderBy(asc(payees.name)),
      db
        .select({ payeeId: payeeAliases.payeeId, alias: payeeAliases.alias })
        .from(payeeAliases)
        .where(eq(payeeAliases.userId, userId))
        .orderBy(asc(payeeAliases.alias)),
    ]);
    return c.json(
      rows.map((row) => ({
        ...row,
        aliases: aliasRows.filter((a) => a.payeeId === row.id).map((a) => a.alias),
      })),
    );
  })
  .post('/payees', validate('json', createBody), async (c) => {
    const db = getDb(c.env.DB);
    const body = c.req.valid('json');
    const userId = c.get('userId');
    const list = [...new Set(body.aliases ?? [])];
    // The payee id is chosen here so the payee and its aliases are written by one atomic batch.
    const payeeId = crypto.randomUUID().replaceAll('-', '');
    try {
      await db.batch([
        db.insert(schema.payees).values({ id: payeeId, userId, name: body.name }),
        ...list.map((alias) => db.insert(schema.payeeAliases).values({ userId, payeeId, alias })),
      ]);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const [existing] = await db
        .select({ id: schema.payees.id })
        .from(schema.payees)
        .where(and(eq(schema.payees.userId, userId), eq(schema.payees.name, body.name)));
      return c.json(existing ? nameTaken : aliasTaken, 409);
    }
    return c.json({ id: payeeId, name: body.name, aliases: list, usage: 0 }, 201);
  })
  .patch('/payees/:id', validate('json', renameBody), async (c) => {
    try {
      const [row] = await getDb(c.env.DB)
        .update(schema.payees)
        .set({ name: c.req.valid('json').name })
        .where(and(eq(schema.payees.id, c.req.param('id')), eq(schema.payees.userId, c.get('userId'))))
        .returning();
      return row ? c.json({ id: row.id, name: row.name }) : c.json({ error: 'NotFoundError' }, 404);
    } catch (error) {
      if (isUniqueViolation(error)) return c.json(nameTaken, 409);
      throw error;
    }
  })
  /** Deleting a payee drops its aliases (cascade) and clears it from transactions, which stay. */
  .delete('/payees/:id', async (c) => {
    const deleted = await getDb(c.env.DB)
      .delete(schema.payees)
      .where(and(eq(schema.payees.id, c.req.param('id')), eq(schema.payees.userId, c.get('userId'))))
      .returning({ id: schema.payees.id });
    return deleted.length ? c.body(null, 204) : c.json({ error: 'NotFoundError' }, 404);
  })
  /** Replaces the aliases of a payee as a whole. */
  .put('/payees/:id/aliases', validate('json', setAliasesBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const payeeId = c.req.param('id');
    const list = [...new Set(c.req.valid('json').aliases)];

    const [payee] = await db
      .select({ id: schema.payees.id })
      .from(schema.payees)
      .where(and(eq(schema.payees.id, payeeId), eq(schema.payees.userId, userId)));
    if (!payee) return c.json({ error: 'NotFoundError' }, 404);

    try {
      await db.batch([
        db.delete(schema.payeeAliases).where(eq(schema.payeeAliases.payeeId, payeeId)),
        ...list.map((alias) => db.insert(schema.payeeAliases).values({ userId, payeeId, alias })),
      ]);
    } catch (error) {
      if (isUniqueViolation(error)) return c.json(aliasTaken, 409);
      throw error;
    }
    return c.json({ aliases: list });
  })
  /** Sets or clears (`null`) the payee of a transaction. */
  .put('/transactions/:id/payee', validate('json', setPayeeBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { payeeId } = c.req.valid('json');

    if (payeeId) {
      const owned = await db
        .select({ id: schema.payees.id })
        .from(schema.payees)
        .where(and(eq(schema.payees.userId, userId), eq(schema.payees.id, payeeId)));
      if (!owned.length) return c.json({ error: 'NotFoundError', message: 'unknown payee' }, 404);
    }
    const updated = await db
      .update(schema.transactions)
      .set({ payeeId })
      .where(and(eq(schema.transactions.id, c.req.param('id')), eq(schema.transactions.userId, userId)))
      .returning({ id: schema.transactions.id });
    return updated.length ? c.json({ payeeId }) : c.json({ error: 'NotFoundError' }, 404);
  });
