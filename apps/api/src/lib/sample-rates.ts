import type { Db } from './db';
import { storeRates, type RateInput } from './rates';
import { addMonths, SAMPLE_MONTHS } from './sample-data';

/** Provider name the fixture quotes are stored under, so they are told apart from real ones. */
export const SAMPLE_RATE_PROVIDER = 'sample';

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
 * Stores the fixture rates in the database the Worker is bound to, which must be a local one: the callers are the
 * local seeding route and the tests. Idempotent, so a second run replaces the quotes it stored before.
 */
export function storeSampleRates(db: Db, today: string): Promise<void> {
  return storeRates(db, SAMPLE_RATE_PROVIDER, sampleRates(today));
}
