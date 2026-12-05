import Big from 'big.js';
import { and, asc, count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { isoDateTime, moneyString, nonNegativeMoney, validate } from '../lib/validation';

const createBody = z.object({
  name: z.string().trim().min(1).max(255),
  currencyCode: z.string().min(1).max(10),
  category: z.enum(schema.ACCOUNT_CATEGORIES).default('general'),
  initialBalance: moneyString.default('0'),
  /** The opening balance in the base currency; converted at today's rate when omitted. */
  refInitialBalance: moneyString.optional(),
  /** Zero means no limit. */
  creditLimit: nonNegativeMoney.default('0'),
  /** The credit limit in the base currency; converted at today's rate when omitted. */
  refCreditLimit: nonNegativeMoney.optional(),
  excludeFromStats: z.boolean().default(false),
});

/**
 * Balances are never edited here: they move only through ledger writes (`LedgerDO`). The credit limit is set
 * through the ledger too, so its base-currency value cannot race a revaluation.
 */
const patchBody = z
  .object({
    name: z.string().trim().min(1).max(255),
    category: z.enum(schema.ACCOUNT_CATEGORIES),
    status: z.enum(schema.ACCOUNT_STATUSES),
    excludeFromStats: z.boolean(),
    creditLimit: nonNegativeMoney,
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

    // The opening balance and credit limit are priced inside `LedgerDO`, in the base currency current then.
    const id = await c.env.LEDGER.getByName(userId).createAccount(body);
    const [created] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, id));
    return c.json(created, 201);
  })
  .patch('/accounts/:id', validate('json', patchBody), async (c) => {
    const { creditLimit, ...fields } = c.req.valid('json');
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const accountId = c.req.param('id');
    const owned = and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, userId));
    // Every field is written by one UPDATE, so a request that fails changes nothing.
    if (creditLimit === undefined) {
      const [updated] = await db
        .update(schema.accounts)
        .set({ ...fields, updatedAt: new Date() })
        .where(owned)
        .returning();
      return updated ? c.json(updated) : c.json({ error: 'NotFoundError' }, 404);
    }
    await c.env.LEDGER.getByName(userId).setCreditLimit({ accountId, creditLimit, fields });
    const [updated] = await db.select().from(schema.accounts).where(owned);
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

    const id = await c.env.LEDGER.getByName(userId).adjustBalance({
      accountId: account.id,
      expectedBalance,
      type: difference.gt(0) ? 'income' : 'expense',
      amount: difference.abs().toFixed(),
      time: body.time ?? new Date(),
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
