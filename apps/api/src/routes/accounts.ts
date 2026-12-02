import Big from 'big.js';
import { and, asc, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { computeRefAmount } from '../lib/ref-amount';
import { isoDateTime, moneyString, validate } from '../lib/validation';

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

const adjustBody = z.object({
  /** The balance the account should have afterwards. */
  balance: moneyString,
  /** The balance the user saw; the adjustment is refused if the account changed since. Read from the account when omitted. */
  expectedBalance: moneyString.optional(),
  time: isoDateTime.optional(),
  note: z.string().max(2048).optional(),
});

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
  })
  /** Records the difference to the wanted balance as an income or expense transaction. */
  .post('/accounts/:id/adjust-balance', validate('json', adjustBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    const [account] = await db
      .select()
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, c.req.param('id')), eq(schema.accounts.userId, userId)));
    if (!account) return c.json({ error: 'NotFoundError' }, 404);

    const expectedBalance = body.expectedBalance ?? account.currentBalance;
    const difference = new Big(body.balance).minus(new Big(expectedBalance));
    if (difference.eq(0)) return c.json({ adjusted: false });

    const amount = difference.abs().toFixed();
    const time = body.time ?? new Date();
    const refAmount = await computeRefAmount(db, { userId, currencyCode: account.currencyCode, amount, time });
    const id = await c.env.LEDGER.getByName(userId).adjustBalance({
      accountId: account.id,
      expectedBalance,
      type: difference.gt(0) ? 'income' : 'expense',
      amount,
      refAmount,
      time,
      note: body.note ?? 'Balance adjustment',
    });
    return c.json({ adjusted: true, transactionId: id }, 201);
  })
  /** Only an account without any transaction (trashed ones included) can go; others are archived instead. */
  .delete('/accounts/:id', async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const id = c.req.param('id');
    const [account] = await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, id), eq(schema.accounts.userId, userId)));
    if (!account) return c.json({ error: 'NotFoundError' }, 404);

    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(schema.transactions)
      .where(and(eq(schema.transactions.accountId, id), eq(schema.transactions.userId, userId)));
    if (total > 0) return c.json({ error: 'account_has_transactions', count: total }, 409);

    await db.delete(schema.accounts).where(and(eq(schema.accounts.id, id), eq(schema.accounts.userId, userId)));
    return c.body(null, 204);
  });
