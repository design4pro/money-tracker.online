import { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { isDemoUserId } from '../lib/demo';
import { findRate } from '../lib/rates';
import { validate } from '../lib/validation';

const query = z.object({
  base: z.string().min(1).max(10),
  quote: z.string().min(1).max(10),
  /** Defaults to today (UTC). */
  date: z.iso.date().optional(),
});

export const ratesRoute = new Hono<AppEnv>().get('/rates', validate('query', query), async (c) => {
  const { base, quote, date } = c.req.valid('query');
  const db = getDb(c.env.DB);
  const includeSample = await isDemoUserId(db, c.get('userId'));
  const rate = await findRate(db, base, quote, date ?? new Date().toISOString().slice(0, 10), { includeSample });
  return rate ? c.json(rate) : c.json({ error: 'not_found', message: `no rate for ${base}/${quote}` }, 404);
});
