import Big from 'big.js';
import { and, desc, eq, lte, sql } from 'drizzle-orm';

import { normalizeMoney, schema } from '@mt/db';

import type { Db } from './db';

export interface RateQuote {
  baseCode: string;
  quoteCode: string;
  /** ISO day (YYYY-MM-DD, UTC) of the stored quote that was used, which can be older than the requested day. */
  date: string;
  rate: string;
}

/** Currency the rate providers quote against; every stored quote is 1 EUR in the quote currency. */
export const PIVOT_CODE = 'EUR';

/** Digits kept when a stored quote is inverted; matches the fractional digits of a stored rate. */
const INVERSE_DECIMAL_PLACES = 18;

async function latestOnOrBefore(db: Db, base: string, quote: string, date: string) {
  const r = schema.exchangeRates;
  const [row] = await db
    .select()
    .from(r)
    .where(and(eq(r.baseCode, base), eq(r.quoteCode, quote), lte(r.date, date)))
    .orderBy(desc(r.date))
    .limit(1);
  return row;
}

/**
 * The rate for 1 `base` in `quote` on a day: the newest stored quote on or before it. A pair stored only in the
 * opposite direction is inverted, and any other pair is derived through EUR. Returns null without a quote.
 */
export async function findRate(db: Db, base: string, quote: string, date: string): Promise<RateQuote | null> {
  const pair = await findStoredPair(db, base, quote, date);
  if (pair || base === PIVOT_CODE || quote === PIVOT_CODE) return pair;

  // Providers quote everything against one pivot currency, so other pairs are derived through it.
  const [toPivot, fromPivot] = await Promise.all([
    findStoredPair(db, base, PIVOT_CODE, date),
    findStoredPair(db, PIVOT_CODE, quote, date),
  ]);
  if (!toPivot || !fromPivot) return null;
  const rate = new Big(toPivot.rate).times(fromPivot.rate).round(INVERSE_DECIMAL_PLACES);
  return {
    baseCode: base,
    quoteCode: quote,
    date: toPivot.date < fromPivot.date ? toPivot.date : fromPivot.date,
    rate: normalizeMoney(rate.toFixed()),
  };
}

async function findStoredPair(db: Db, base: string, quote: string, date: string): Promise<RateQuote | null> {
  if (base === quote) return { baseCode: base, quoteCode: quote, date, rate: '1' };

  const direct = await latestOnOrBefore(db, base, quote, date);
  const inverse = await latestOnOrBefore(db, quote, base, date);
  const best = direct && inverse ? (inverse.date > direct.date ? inverse : direct) : (direct ?? inverse);
  if (!best) return null;
  if (best === direct) return { baseCode: base, quoteCode: quote, date: best.date, rate: best.rate };
  const inverted = new Big(1).div(new Big(best.rate)).round(INVERSE_DECIMAL_PLACES);
  return { baseCode: base, quoteCode: quote, date: best.date, rate: normalizeMoney(inverted.toFixed()) };
}

export interface RateInput {
  baseCode: string;
  quoteCode: string;
  date: string;
  rate: string;
}

/** Stores quotes idempotently: a second write for the same pair and day replaces the first. */
export async function storeRates(db: Db, provider: string, rates: RateInput[]): Promise<void> {
  const chunk = 10; // keeps each statement below D1's bound-parameter limit
  for (let i = 0; i < rates.length; i += chunk) {
    await db
      .insert(schema.exchangeRates)
      .values(rates.slice(i, i + chunk).map((r) => ({ ...r, rate: normalizeMoney(r.rate), provider })))
      .onConflictDoUpdate({
        target: [schema.exchangeRates.baseCode, schema.exchangeRates.quoteCode, schema.exchangeRates.date],
        set: { rate: sql`excluded.rate`, provider: sql`excluded.provider` },
      });
  }
}
