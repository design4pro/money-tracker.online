import Big from 'big.js';
import { and, desc, eq, lte, ne, or, sql, type SQL } from 'drizzle-orm';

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

/** Provider name the fixture quotes of the sample ledger are stored under, so they are told apart from real ones. */
export const SAMPLE_RATE_PROVIDER = 'sample';

/**
 * Provider name of the fixture quotes the local seeding route stores. Unlike `sample` it is not left out of a lookup,
 * so the normal user that route seeds is priced like any other; the route is closed on a deployed host.
 */
export const DEV_SAMPLE_RATE_PROVIDER = 'dev-sample';

export interface RateScope {
  /**
   * Whether the fixture quotes (provider `sample`) count. Only a demo account sees them: for anyone else they would
   * stand in for a real quote that is missing, so a lookup without them fails the way it does without any rate.
   */
  includeSample?: boolean;
}

/** The condition that leaves the fixture quotes out of a lookup, unless the scope asks for them. */
function sampleFilter({ includeSample = false }: RateScope): SQL | undefined {
  return includeSample ? undefined : ne(schema.exchangeRates.provider, SAMPLE_RATE_PROVIDER);
}

interface StoredQuote {
  date: string;
  rate: string;
}

/** The newest stored quote of `base` in `quote` on or before a day, without any inversion. */
type StoredLookup = (base: string, quote: string, date: string) => Promise<StoredQuote | undefined>;

function dbLookup(db: Db, scope: RateScope): StoredLookup {
  const r = schema.exchangeRates;
  return async (base, quote, date) => {
    const [row] = await db
      .select()
      .from(r)
      .where(and(eq(r.baseCode, base), eq(r.quoteCode, quote), lte(r.date, date), sampleFilter(scope)))
      .orderBy(desc(r.date))
      .limit(1);
    return row;
  };
}

/**
 * The rate for 1 `base` in `quote` on a day: the newest stored quote on or before it. A pair stored only in the
 * opposite direction is inverted, and any other pair is derived through EUR. Returns null without a quote.
 */
export function findRate(
  db: Db,
  base: string,
  quote: string,
  date: string,
  scope: RateScope = {},
): Promise<RateQuote | null> {
  return resolveRate(dbLookup(db, scope), base, quote, date);
}

async function resolveRate(lookup: StoredLookup, base: string, quote: string, date: string): Promise<RateQuote | null> {
  const pair = await resolveStoredPair(lookup, base, quote, date);
  if (pair || base === PIVOT_CODE || quote === PIVOT_CODE) return pair;

  // Providers quote everything against one pivot currency, so other pairs are derived through it.
  const [toPivot, fromPivot] = await Promise.all([
    resolveStoredPair(lookup, base, PIVOT_CODE, date),
    resolveStoredPair(lookup, PIVOT_CODE, quote, date),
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

async function resolveStoredPair(
  lookup: StoredLookup,
  base: string,
  quote: string,
  date: string,
): Promise<RateQuote | null> {
  if (base === quote) return { baseCode: base, quoteCode: quote, date, rate: '1' };

  const direct = await lookup(base, quote, date);
  const inverse = await lookup(quote, base, date);
  const best = direct && inverse ? (inverse.date > direct.date ? inverse : direct) : (direct ?? inverse);
  if (!best) return null;
  if (best === direct) return { baseCode: base, quoteCode: quote, date: best.date, rate: best.rate };
  const inverted = new Big(1).div(new Big(best.rate)).round(INVERSE_DECIMAL_PLACES);
  return { baseCode: base, quoteCode: quote, date: best.date, rate: normalizeMoney(inverted.toFixed()) };
}

export interface RateTable {
  /** Same answer as `findRate` (with the scope the table was loaded for) for a currency in the table and its base currency, without a database call. */
  find(base: string, quote: string, date: string): Promise<RateQuote | null>;
}

/**
 * Loads every stored quote that `findRate` could use to convert each of `currencyCodes` into `baseCode` (the direct
 * and inverse quotes and both EUR legs), at most one query per currency (each pair is read once), and answers "newest on or before a day" from memory
 * with the same inversion and EUR cross rules. Pricing a long history then costs a fixed number of queries.
 */
export async function rateTable(
  db: Db,
  currencyCodes: Iterable<string>,
  baseCode: string,
  scope: RateScope = {},
): Promise<RateTable> {
  const r = schema.exchangeRates;
  const series = new Map<string, StoredQuote[]>();
  const loaded = new Set<string>();

  for (const code of new Set(currencyCodes)) {
    if (code === baseCode) continue;
    const legs = [
      [code, baseCode],
      [baseCode, code],
      [code, PIVOT_CODE],
      [PIVOT_CODE, code],
      [PIVOT_CODE, baseCode],
      [baseCode, PIVOT_CODE],
    ].filter(([a, b]) => a !== b && !loaded.has(`${a}|${b}`));
    // The legs through EUR and the base are shared by every currency: each pair is read once so its list stays sorted
    // and free of duplicates for the binary search.
    if (legs.length === 0) continue;
    for (const [a, b] of legs) loaded.add(`${a}|${b}`);
    const rows = await db
      .select()
      .from(r)
      .where(and(or(...legs.map(([a, b]) => and(eq(r.baseCode, a!), eq(r.quoteCode, b!)))), sampleFilter(scope)))
      .orderBy(r.date);
    for (const row of rows) {
      const key = `${row.baseCode}|${row.quoteCode}`;
      const list = series.get(key) ?? [];
      list.push({ date: row.date, rate: row.rate });
      series.set(key, list);
    }
  }

  const lookup: StoredLookup = async (base, quote, date) => {
    const list = series.get(`${base}|${quote}`);
    if (!list) return undefined;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.date <= date) lo = mid + 1;
      else hi = mid;
    }
    return lo === 0 ? undefined : list[lo - 1];
  };
  return { find: (base, quote, date) => resolveRate(lookup, base, quote, date) };
}

export interface RateInput {
  baseCode: string;
  quoteCode: string;
  date: string;
  rate: string;
}

/**
 * Stores quotes idempotently. The stored quote of a pair and day is keyed without its provider, so a second write for
 * it replaces the first, or with `keepExisting` leaves it as it is, or with `replaceOnlyProvider` replaces it only
 * when that provider stored it.
 */
export async function storeRates(
  db: Db,
  provider: string,
  rates: RateInput[],
  { keepExisting = false, replaceOnlyProvider }: { keepExisting?: boolean; replaceOnlyProvider?: string } = {},
): Promise<void> {
  const chunk = 10; // keeps each statement below D1's bound-parameter limit
  const target = [schema.exchangeRates.baseCode, schema.exchangeRates.quoteCode, schema.exchangeRates.date];
  for (let i = 0; i < rates.length; i += chunk) {
    const insert = db
      .insert(schema.exchangeRates)
      .values(rates.slice(i, i + chunk).map((r) => ({ ...r, rate: normalizeMoney(r.rate), provider })));
    await (keepExisting
      ? insert.onConflictDoNothing({ target })
      : insert.onConflictDoUpdate({
          target,
          set: { rate: sql`excluded.rate`, provider: sql`excluded.provider` },
          ...(replaceOnlyProvider === undefined
            ? {}
            : { setWhere: eq(schema.exchangeRates.provider, replaceOnlyProvider) }),
        }));
  }
}
