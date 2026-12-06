import { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv, Bindings } from '../env';
import { getDb } from '../lib/db';
import { storeSampleRates } from '../lib/sample-rates';
import { validate } from '../lib/validation';

const body = z.object({
  seed: z.number().int().min(0).max(0xffffffff).default(1),
  /** The day the sample ledger counts back from; the real current day when left out. A scripted run fixes it. */
  today: z.iso.date().optional(),
  /** Makes the ids repeat, for a run on a fresh database that must give the same ids each time (the screenshots). */
  idSalt: z.string().min(1).max(64).optional(),
});

/** The hosts of a local run: the only ones where the seeding route answers. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Seeding is for a local database only: it takes `ENABLE_DEV_SEED=true` in `apps/api/.dev.vars` and a `BASE_URL` on a
 * local host, so setting the variable on a deployed Worker is not enough to open the route.
 */
export function devSeedEnabled(env: Bindings): boolean {
  if (env.ENABLE_DEV_SEED !== 'true') return false;
  try {
    return LOCAL_HOSTS.has(new URL(env.BASE_URL).hostname);
  } catch {
    return false;
  }
}

/**
 * Fills the signed-in user's empty ledger with the sample data, for local development, the screenshot script and the
 * e2e suite. The fixture exchange rates go into the local rates table first; the ledger itself is written only by the
 * user's `LedgerDO`.
 */
export const devSeedRoute = new Hono<AppEnv>().post(
  '/dev/sample-data',
  async (c, next) => (devSeedEnabled(c.env) ? next() : c.json({ error: 'not_found' }, 404)),
  validate('json', body),
  async (c) => {
    const { seed, idSalt, today = new Date().toISOString().slice(0, 10) } = c.req.valid('json');
    await storeSampleRates(getDb(c.env.DB), today);
    const result = await c.env.LEDGER.getByName(c.get('userId')).seedSampleData({ today, seed, idSalt });
    if (result.ok) return c.json({ seeded: true }, 201);
    const status = result.error === 'account_not_empty' ? 409 : 500;
    return c.json({ error: result.error }, status);
  },
);
