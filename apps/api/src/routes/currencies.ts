import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { validate } from '../lib/validation';

export const currenciesRoute = new Hono<AppEnv>()
  .get('/currencies', async (c) => c.json(await getDb(c.env.DB).select().from(schema.currencies)))
  .get('/settings', async (c) => {
    const [row] = await getDb(c.env.DB)
      .select()
      .from(schema.userSettings)
      .where(eq(schema.userSettings.userId, c.get('userId')));
    return c.json({ baseCurrencyCode: row?.baseCurrencyCode ?? null });
  })
  .put('/settings', validate('json', z.object({ baseCurrencyCode: z.string().min(1).max(10) })), async (c) => {
    const { baseCurrencyCode } = c.req.valid('json');
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const [currency] = await db.select().from(schema.currencies).where(eq(schema.currencies.code, baseCurrencyCode));
    if (!currency) return c.json({ error: 'validation_error', message: 'unknown currency' }, 422);
    const [previous] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
    await db
      .insert(schema.userSettings)
      .values({ userId, baseCurrencyCode })
      .onConflictDoUpdate({ target: schema.userSettings.userId, set: { baseCurrencyCode } });
    // History keeps its own currency amounts; only the base-currency mirror is recomputed, after the response.
    if (previous?.baseCurrencyCode !== baseCurrencyCode) {
      c.executionCtx.waitUntil(
        c.env.LEDGER.getByName(userId)
          .revalue()
          .then(
            (result) => console.log(`revalued ${result.accounts} accounts, ${result.skipped} rows without a rate`),
            (error) => console.error('revaluation failed', error),
          ),
      );
    }
    return c.json({ baseCurrencyCode });
  });
