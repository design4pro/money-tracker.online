import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { nameKey } from '../lib/csv-import';
import { getDb } from '../lib/db';
import { deletePayeeStatements, findPayeeByName, ignoreNameStatement } from '../lib/payees';
import { validate } from '../lib/validation';

const MAX_ALIASES = 20;

const name = z.string().trim().min(1).max(200);
const aliases = z.array(name).max(MAX_ALIASES);
const createBody = z.object({ name, aliases: aliases.optional() });
const renameBody = z.object({ name });
const setAliasesBody = z.object({ aliases });
const setPayeeBody = z.object({ payeeId: z.string().min(1).nullable() });
const ignoreNameBody = z.object({ name, force: z.boolean().optional() });

const nameTaken = { error: 'payee_name_taken' } as const;
const aliasTaken = { error: 'payee_alias_taken' } as const;
const isUniqueViolation = (error: unknown) => String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE');

const ignored = schema.payeeIgnoredNames;
const ignoredEntry = { id: ignored.id, name: ignored.name, createdAt: ignored.createdAt };

export const payeesRoute = new Hono<AppEnv>()
  /** The names CSV import never turns into a payee, newest first. */
  .get('/payees/ignored-names', async (c) => {
    const rows = await getDb(c.env.DB)
      .select(ignoredEntry)
      .from(ignored)
      .where(eq(ignored.userId, c.get('userId')))
      // Names added in the same millisecond keep the order they were written in.
      .orderBy(desc(ignored.createdAt), desc(sql`rowid`));
    return c.json(rows);
  })
  /**
   * Adds a name to the list; a name already on it is answered as it is, with 200. A name that stands for a payee is
   * refused with that payee, unless `force` says to delete it in the batch that adds the name.
   */
  .post('/payees/ignored-names', validate('json', ignoreNameBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { name, force } = c.req.valid('json');
    const entry = () =>
      db
        .select(ignoredEntry)
        .from(ignored)
        .where(and(eq(ignored.userId, userId), eq(ignored.normalizedName, nameKey(name))));
    const [existing] = await entry();
    if (existing) return c.json(existing, 200);

    const payee = await findPayeeByName(db, userId, name);
    if (payee && !force) return c.json(payee, 409);
    const [added] = await c.env.DB.batch([
      ignoreNameStatement(c.env.DB, userId, name),
      ...(payee ? deletePayeeStatements(c.env.DB, userId, payee) : []),
    ]);
    const [row] = await entry();
    return c.json(row, added!.meta.changes > 0 ? 201 : 200);
  })
  .delete('/payees/ignored-names/:id', async (c) => {
    const [removed] = await getDb(c.env.DB)
      .delete(ignored)
      .where(and(eq(ignored.id, c.req.param('id')), eq(ignored.userId, c.get('userId'))))
      .returning({ id: ignored.id });
    return removed ? c.body(null, 204) : c.json({ error: 'NotFoundError' }, 404);
  })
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
    const userId = c.get('userId');
    const [payee] = await getDb(c.env.DB)
      .select({ id: schema.payees.id, name: schema.payees.name })
      .from(schema.payees)
      .where(and(eq(schema.payees.id, c.req.param('id')), eq(schema.payees.userId, userId)));
    if (!payee) return c.json({ error: 'NotFoundError' }, 404);
    await c.env.DB.batch(deletePayeeStatements(c.env.DB, userId, payee));
    return c.body(null, 204);
  })
  /** Deletes a payee and puts its name and its aliases on the ignored list; `addedCount` counts the new entries. */
  .post('/payees/:id/delete-and-ignore', async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const [payee] = await db
      .select({ id: schema.payees.id, name: schema.payees.name })
      .from(schema.payees)
      .where(and(eq(schema.payees.id, c.req.param('id')), eq(schema.payees.userId, userId)));
    if (!payee) return c.json({ error: 'NotFoundError' }, 404);
    const aliasRows = await db
      .select({ alias: schema.payeeAliases.alias })
      .from(schema.payeeAliases)
      .where(and(eq(schema.payeeAliases.payeeId, payee.id), eq(schema.payeeAliases.userId, userId)))
      .orderBy(asc(schema.payeeAliases.alias));
    const names = [payee.name, ...aliasRows.map((row) => row.alias)];
    const results = await c.env.DB.batch([
      ...names.map((name) => ignoreNameStatement(c.env.DB, userId, name)),
      ...deletePayeeStatements(c.env.DB, userId, payee),
    ]);
    const addedCount = results.slice(0, names.length).reduce((sum, result) => sum + result.meta.changes, 0);
    return c.json({ addedCount });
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
    const { payeeId } = c.req.valid('json');
    await c.env.LEDGER.getByName(c.get('userId')).setTransactionLabels(c.req.param('id'), { payeeId });
    return c.json({ payeeId });
  });
