import { schema } from '@mt/db';

import { getDb } from './db';
import { fetchLatestRates, PROVIDER } from './frankfurter';
import { storeRates } from './rates';

/** Cron entry point: pulls the latest ECB rates for the known currencies and stores them. Returns the count. */
export async function refreshRates(d1: D1Database, fetcher?: typeof fetch): Promise<number> {
  const db = getDb(d1);
  const known = new Set((await db.select({ code: schema.currencies.code }).from(schema.currencies)).map((c) => c.code));
  const rates = await fetchLatestRates(known, fetcher);
  await storeRates(db, PROVIDER, rates);
  return rates.length;
}
