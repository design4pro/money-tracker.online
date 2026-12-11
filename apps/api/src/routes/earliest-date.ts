import { Hono } from 'hono';

import type { EarliestDateDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { earliestStatisticsTime } from '../lib/stats';

/** The first day of the user's statistics, where an "All time" report range starts. */
export const earliestDateRoute = new Hono<AppEnv>().get('/analytics/earliest-date', async (c) => {
  const first = await earliestStatisticsTime(getDb(c.env.DB), c.get('userId'));
  const body: EarliestDateDto = { date: first?.toISOString().slice(0, 10) ?? null };
  return c.json(body);
});
