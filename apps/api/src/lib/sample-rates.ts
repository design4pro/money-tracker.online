import { eq, min } from 'drizzle-orm';

import { schema } from '@mt/db';

import type { Db } from './db';
import { DEV_SAMPLE_RATE_PROVIDER, SAMPLE_RATE_PROVIDER, storeRates, type RateInput } from './rates';
import { addMonths, SAMPLE_MONTHS } from './sample-data';

export { SAMPLE_RATE_PROVIDER };

/** Offsets in ten-thousandths, repeated by month: a plausible wobble around a fixed level, with no floats involved. */
const WOBBLE = [0, 120, 240, 300, 260, 140, -20, -150, -260, -300, -200, -80];

/** `level` ("1.1000") moved by `offset` ten-thousandths. */
function quote(level: string, offset: number): string {
  const [whole, fraction = ''] = level.split('.');
  const tenThousandths = Number(whole) * 10_000 + Number(fraction.padEnd(4, '0')) + offset;
  return `${Math.trunc(tenThousandths / 10_000)}.${String(tenThousandths % 10_000).padStart(4, '0')}`;
}

/**
 * Fixture exchange rates for the sample ledger: 1 EUR in USD and in PLN on the first of every month it covers, and on
 * `today`. They come before the ledger because every amount is priced with the lookup that every write uses.
 */
export function sampleRates(today: string): RateInput[] {
  const days: string[] = [];
  for (let back = SAMPLE_MONTHS; back >= 0; back -= 1) days.push(addMonths(`${today.slice(0, 8)}01`, -back));
  days.push(today);
  return days.flatMap((date, index) => [
    { baseCode: 'EUR', quoteCode: 'USD', date, rate: quote('1.1000', WOBBLE[index % WOBBLE.length]!) },
    { baseCode: 'EUR', quoteCode: 'PLN', date, rate: quote('4.3000', WOBBLE[(index + 5) % WOBBLE.length]! * 2) },
  ]);
}

/**
 * Stores the fixture rates of the local seeding route under the provider `dev-sample`, which lookups do not leave out.
 * The database must be a local one. A second run replaces only the quotes `dev-sample` stored before: a real quote or
 * a demo fixture quote of the same pair and day stays.
 */
export function storeSampleRates(db: Db, today: string): Promise<void> {
  return storeRates(db, DEV_SAMPLE_RATE_PROVIDER, sampleRates(today), {
    replaceOnlyProvider: DEV_SAMPLE_RATE_PROVIDER,
  });
}

/**
 * Gives a database with real rates the history the sample ledger needs, without touching a real quote: a pair gets
 * fixture quotes only for the days before its oldest stored quote, and none replaces a quote already stored. Newer
 * days are priced by the real quotes, which the lookup takes as the newest on or before the day.
 */
export async function ensureSampleRates(db: Db, today: string): Promise<void> {
  const r = schema.exchangeRates;
  const oldest = await db
    .select({ quoteCode: r.quoteCode, date: min(r.date) })
    .from(r)
    .where(eq(r.baseCode, 'EUR'))
    .groupBy(r.quoteCode);
  const oldestOf = new Map(oldest.map((row) => [row.quoteCode, row.date ?? '']));
  const missing = sampleRates(today).filter((q) => q.date < (oldestOf.get(q.quoteCode) ?? '9999-12-31'));
  if (missing.length > 0) await storeRates(db, SAMPLE_RATE_PROVIDER, missing, { keepExisting: true });
}
