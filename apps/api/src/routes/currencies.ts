import { asc, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { validate } from '../lib/validation';

/** Keeps the insert within D1's bound-parameter limit (two parameters per row). */
const MAX_USER_CURRENCIES = 50;

export const currenciesRoute = new Hono<AppEnv>()
  .get('/currencies', async (c) => c.json(await getDb(c.env.DB).select().from(schema.currencies)))
  .get('/settings', async (c) => {
    const [row] = await getDb(c.env.DB)
      .select()
      .from(schema.userSettings)
      .where(eq(schema.userSettings.userId, c.get('userId')));
    const chosen = await getDb(c.env.DB)
      .select({ code: schema.userCurrencies.currencyCode })
      .from(schema.userCurrencies)
      .where(eq(schema.userCurrencies.userId, c.get('userId')))
      .orderBy(asc(schema.userCurrencies.currencyCode));
    const baseCurrencyChange = await c.env.LEDGER.getByName(c.get('userId')).baseCurrencyChange();
    return c.json({
      baseCurrencyCode: row?.baseCurrencyCode ?? null,
      baseCurrencyChange,
      currencyCodes: chosen.map((r) => r.code),
      includeCreditLimitInStats: row?.includeCreditLimitInStats ?? false,
    });
  })
  /** Replaces the list of currencies the user works with. An empty list means every currency is offered. */
  .put(
    '/settings/currencies',
    validate('json', z.object({ codes: z.array(z.string().min(1).max(10)).max(MAX_USER_CURRENCIES) })),
    async (c) => {
      const db = getDb(c.env.DB);
      const userId = c.get('userId');
      const codes = [...new Set(c.req.valid('json').codes)];
      const known = codes.length
        ? await db.select().from(schema.currencies).where(inArray(schema.currencies.code, codes))
        : [];
      if (known.length !== codes.length) return c.json({ error: 'validation_error', message: 'unknown currency' }, 422);
      // One batch, so a failure never leaves the list half replaced.
      await db.batch([
        db.delete(schema.userCurrencies).where(eq(schema.userCurrencies.userId, userId)),
        ...(codes.length
          ? [db.insert(schema.userCurrencies).values(codes.map((currencyCode) => ({ userId, currencyCode })))]
          : []),
      ]);
      return c.json({ currencyCodes: codes.sort() });
    },
  )
  /**
   * Saves the base currency and answers the change's status: 202 while it runs (started, restarted or already
   * running), 200 when nothing starts. The accounts are revalued one at a time by the user's `LedgerDO` (ADR-0004).
   */
  .put(
    '/settings',
    validate(
      'json',
      z.object({ baseCurrencyCode: z.string().min(1).max(10), clearBudgetAmounts: z.boolean().optional() }),
    ),
    async (c) => {
      const { baseCurrencyCode, clearBudgetAmounts } = c.req.valid('json');
      const [currency] = await getDb(c.env.DB)
        .select()
        .from(schema.currencies)
        .where(eq(schema.currencies.code, baseCurrencyCode));
      if (!currency) return c.json({ error: 'validation_error', message: 'unknown currency' }, 422);
      const result = await c.env.LEDGER.getByName(c.get('userId')).changeBaseCurrency({
        baseCurrencyCode,
        clearBudgetAmounts,
      });
      if (!result.ok) return c.json({ error: result.error, count: result.count }, 409);
      return c.json(result.status, result.status.state === 'running' ? 202 : 200);
    },
  )
  /** Saves the settings other than the base currency; only the fields sent change. */
  .patch('/settings', validate('json', z.object({ includeCreditLimitInStats: z.boolean().optional() })), async (c) => {
    const { includeCreditLimitInStats } = c.req.valid('json');
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    if (includeCreditLimitInStats !== undefined) {
      await db
        .insert(schema.userSettings)
        .values({ userId, includeCreditLimitInStats })
        .onConflictDoUpdate({ target: schema.userSettings.userId, set: { includeCreditLimitInStats } });
    }
    const [row] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
    return c.json({ includeCreditLimitInStats: row?.includeCreditLimitInStats ?? false });
  });
