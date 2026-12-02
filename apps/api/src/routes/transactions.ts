import { and, desc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { assertOwnCategory } from '../lib/ownership';
import { accountCurrency, computeRefAmount } from '../lib/ref-amount';
import { isoDateTime, moneyString, validate } from '../lib/validation';

const createBody = z.object({
  accountId: z.string().min(1),
  type: z.enum(schema.TRANSACTION_TYPES),
  /** Unsigned, in the account's currency. */
  amount: moneyString,
  /** Unsigned, the same value in the user's base currency. Computed from the exchange rate when omitted. */
  refAmount: moneyString.optional(),
  time: isoDateTime,
  categoryId: z.string().nullish(),
  note: z.string().max(2048).nullish(),
  isPlanned: z.boolean().optional(),
});

/** Every field is optional; a different `accountId` moves the transaction to that account. */
const updateBody = createBody.partial();

const transferBody = z.object({
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
  fromAmount: moneyString,
  toAmount: moneyString,
  /** The transferred value in the base currency, computed from `fromAmount` when omitted. */
  refAmount: moneyString.optional(),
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
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    await assertOwnCategory(db, userId, body.categoryId);
    const refAmount =
      body.refAmount ??
      (await computeRefAmount(db, {
        userId,
        currencyCode: await accountCurrency(db, userId, body.accountId),
        amount: body.amount,
        time: body.time,
      }));
    const id = await c.env.LEDGER.getByName(userId).createTransaction({ ...body, refAmount });
    const [row] = await db.select().from(schema.transactions).where(eq(schema.transactions.id, id));
    return c.json(row, 201);
  })
  .patch('/transactions/:id', validate('json', updateBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const id = c.req.param('id');
    const body = c.req.valid('json');
    const t = schema.transactions;
    await assertOwnCategory(db, userId, body.categoryId);
    const newCurrency = body.accountId ? await accountCurrency(db, userId, body.accountId) : undefined;

    let refAmount = body.refAmount;
    // A new amount or day changes the base-currency value, so it is recomputed unless the client sends one.
    if (refAmount === undefined && (body.amount !== undefined || body.time !== undefined)) {
      const [current] = await db
        .select()
        .from(t)
        .where(and(eq(t.id, id), eq(t.userId, userId)));
      if (!current) throw new NotFoundError(`transaction ${id}`);
      refAmount = await computeRefAmount(db, {
        userId,
        currencyCode: newCurrency ?? current.currencyCode,
        amount: body.amount ?? current.amount,
        time: body.time ?? current.time,
      });
    }
    await c.env.LEDGER.getByName(userId).updateTransaction({ id, ...body, refAmount });
    const [row] = await db.select().from(t).where(eq(t.id, id));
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
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    const refAmount =
      body.refAmount ??
      (await computeRefAmount(db, {
        userId,
        currencyCode: await accountCurrency(db, userId, body.fromAccountId),
        amount: body.fromAmount,
        time: body.time,
      }));
    const result = await c.env.LEDGER.getByName(userId).createTransfer({ ...body, refAmount });
    return c.json(result, 201);
  });
