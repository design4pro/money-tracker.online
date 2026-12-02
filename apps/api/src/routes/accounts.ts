import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { computeRefAmount } from '../lib/ref-amount';
import { moneyString, validate } from '../lib/validation';

const createBody = z.object({
  name: z.string().trim().min(1).max(255),
  currencyCode: z.string().min(1).max(10),
  category: z.enum(schema.ACCOUNT_CATEGORIES).default('general'),
  initialBalance: moneyString.default('0'),
  /** The opening balance in the base currency; converted at today's rate when omitted. */
  refInitialBalance: moneyString.optional(),
  creditLimit: moneyString.default('0'),
  excludeFromStats: z.boolean().default(false),
});

/** Balances are never edited here: they move only through ledger writes (`LedgerDO`). */
const patchBody = z
  .object({
    name: z.string().trim().min(1).max(255),
    category: z.enum(schema.ACCOUNT_CATEGORIES),
    status: z.enum(schema.ACCOUNT_STATUSES),
    excludeFromStats: z.boolean(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'nothing to update' });

export const accountsRoute = new Hono<AppEnv>()
  .get('/accounts', async (c) => {
    const rows = await getDb(c.env.DB)
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, c.get('userId')))
      .orderBy(asc(schema.accounts.createdAt), asc(schema.accounts.id));
    return c.json(rows);
  })
  .get('/accounts/:id', async (c) => {
    const [row] = await getDb(c.env.DB)
      .select()
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, c.req.param('id')), eq(schema.accounts.userId, c.get('userId'))));
    return row ? c.json(row) : c.json({ error: 'NotFoundError' }, 404);
  })
  .post('/accounts', validate('json', createBody), async (c) => {
    const body = c.req.valid('json');
    const userId = c.get('userId');
    const db = getDb(c.env.DB);

    const [currency] = await db.select().from(schema.currencies).where(eq(schema.currencies.code, body.currencyCode));
    if (!currency) return c.json({ error: 'validation_error', message: 'unknown currency' }, 422);

    // Without a base currency there is nothing to convert to, so the mirror equals the account's own value.
    const [settings] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
    const baseCurrency = settings?.baseCurrencyCode ?? null;
    const needsConversion = baseCurrency !== null && baseCurrency !== body.currencyCode;
    const refInitial =
      body.refInitialBalance ??
      (needsConversion
        ? await computeRefAmount(db, {
            userId,
            currencyCode: body.currencyCode,
            amount: body.initialBalance,
            time: new Date(),
          })
        : body.initialBalance);

    const [created] = await db
      .insert(schema.accounts)
      .values({
        userId,
        name: body.name,
        category: body.category,
        currencyCode: body.currencyCode,
        initialBalance: body.initialBalance,
        currentBalance: body.initialBalance,
        refInitialBalance: refInitial,
        refCurrentBalance: refInitial,
        creditLimit: body.creditLimit,
        refCreditLimit: body.creditLimit,
        excludeFromStats: body.excludeFromStats,
      })
      .returning();
    return c.json(created, 201);
  })
  .patch('/accounts/:id', validate('json', patchBody), async (c) => {
    const [updated] = await getDb(c.env.DB)
      .update(schema.accounts)
      .set({ ...c.req.valid('json'), updatedAt: new Date() })
      .where(and(eq(schema.accounts.id, c.req.param('id')), eq(schema.accounts.userId, c.get('userId'))))
      .returning();
    return updated ? c.json(updated) : c.json({ error: 'NotFoundError' }, 404);
  });
