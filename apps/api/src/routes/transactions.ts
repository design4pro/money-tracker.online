import { and, desc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { isoDateTime, moneyString, validate } from '../lib/validation';

const createBody = z.object({
  accountId: z.string().min(1),
  type: z.enum(schema.TRANSACTION_TYPES),
  /** Unsigned, in the account's currency. */
  amount: moneyString,
  /** Unsigned, the same value in the user's base currency. */
  refAmount: moneyString,
  time: isoDateTime,
  categoryId: z.string().nullish(),
  note: z.string().max(2048).nullish(),
  isPlanned: z.boolean().optional(),
});

/** Every field is optional; the account of a transaction cannot be changed. */
const updateBody = createBody.omit({ accountId: true }).partial();

const transferBody = z.object({
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
  fromAmount: moneyString,
  toAmount: moneyString,
  refAmount: moneyString,
  time: isoDateTime,
  note: z.string().max(2048).nullish(),
});

const listQuery = z.object({
  accountId: z.string().optional(),
  /** Only the trash when `true`; trashed rows are hidden otherwise. */
  trashed: z.enum(['true', 'false']).default('false'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Cursor from the previous page's `nextCursor`. */
  cursor: z.string().optional(),
});

/** Cursor = `<time ms>:<id>` of the last row; pages are ordered by time, then id, descending. */
function decodeCursor(cursor: string | undefined): { time: number; id: string } | null {
  if (!cursor) return null;
  const [time, id] = cursor.split(':');
  const ms = Number(time);
  return id && Number.isFinite(ms) ? { time: ms, id } : null;
}

export const transactionsRoute = new Hono<AppEnv>()
  .get('/transactions', validate('query', listQuery), async (c) => {
    const query = c.req.valid('query');
    const cursor = decodeCursor(query.cursor);
    const t = schema.transactions;

    const rows = await getDb(c.env.DB)
      .select()
      .from(t)
      .where(
        and(
          eq(t.userId, c.get('userId')),
          query.accountId ? eq(t.accountId, query.accountId) : undefined,
          query.trashed === 'true' ? isNotNull(t.deletedAt) : isNull(t.deletedAt),
          cursor
            ? or(lt(t.time, new Date(cursor.time)), and(eq(t.time, new Date(cursor.time)), lt(t.id, cursor.id)))
            : undefined,
        ),
      )
      .orderBy(desc(t.time), desc(t.id))
      .limit(query.limit + 1);

    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return c.json({
      items: page,
      nextCursor: rows.length > query.limit && last ? `${last.time.getTime()}:${last.id}` : null,
    });
  })
  .post('/transactions', validate('json', createBody), async (c) => {
    const ledger = c.env.LEDGER.getByName(c.get('userId'));
    const id = await ledger.createTransaction(c.req.valid('json'));
    const [row] = await getDb(c.env.DB).select().from(schema.transactions).where(eq(schema.transactions.id, id));
    return c.json(row, 201);
  })
  .patch('/transactions/:id', validate('json', updateBody), async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).updateTransaction({ id: c.req.param('id'), ...c.req.valid('json') });
    const [row] = await getDb(c.env.DB)
      .select()
      .from(schema.transactions)
      .where(eq(schema.transactions.id, c.req.param('id')));
    return c.json(row);
  })
  .post('/transactions/:id/trash', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).trashTransaction(c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/transactions/:id/restore', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).restoreTransaction(c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/transfers', validate('json', transferBody), async (c) => {
    const result = await c.env.LEDGER.getByName(c.get('userId')).createTransfer(c.req.valid('json'));
    return c.json(result, 201);
  });
