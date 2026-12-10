import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import type { EarliestDateDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { earliestCountedTime } from '../lib/stats';

/** Where the user's statistics begin: their first counted transaction or the day their first counted account was created. */
export const earliestDateRoute = new Hono<AppEnv>().get('/analytics/earliest-date', async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get('userId');
  const a = schema.accounts;
  const [transaction, [account]] = await Promise.all([
    earliestCountedTime(db, userId),
    db
      .select({ createdAt: a.createdAt })
      .from(a)
      .where(and(eq(a.userId, userId), eq(a.excludeFromStats, false)))
      .orderBy(asc(a.createdAt))
      .limit(1),
  ]);
  const [first] = [transaction, account?.createdAt]
    .flatMap((time) => (time ? [time.toISOString().slice(0, 10)] : []))
    .sort();
  const body: EarliestDateDto = { date: first ?? null };
  return c.json(body);
});
