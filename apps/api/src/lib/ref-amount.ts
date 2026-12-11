import Big from 'big.js';
import { and, eq } from 'drizzle-orm';

import { normalizeMoney, schema } from '@mt/db';
import { NotFoundError, ValidationError } from '@mt/ledger';

import type { Db } from './db';
import { isDemoUserId } from './demo';
import { findRate, rateTable, type RateScope } from './rates';

/** The account's currency; unknown or foreign accounts are a 404, like everywhere else in the API. */
export async function accountCurrency(db: Db, userId: string, accountId: string): Promise<string> {
  const a = schema.accounts;
  const [row] = await db
    .select({ currencyCode: a.currencyCode })
    .from(a)
    .where(and(eq(a.id, accountId), eq(a.userId, userId)));
  if (!row) throw new NotFoundError(`account ${accountId}`);
  return row.currencyCode;
}

async function baseCurrency(db: Db, userId: string) {
  const [settings] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  const baseCode = settings?.baseCurrencyCode ?? null;
  const [base] = baseCode
    ? await db.select().from(schema.currencies).where(eq(schema.currencies.code, baseCode))
    : [undefined];
  return { baseCode, decimals: base?.decimals ?? 2 };
}

type FindQuote = (base: string, quote: string, day: string) => Promise<{ rate: string } | null>;

/** A converter that takes its quotes from `find`, looked up once per currency and day. */
function converterWith(baseCode: string | null, decimals: number, find: FindQuote) {
  const quotes = new Map<string, Promise<Awaited<ReturnType<FindQuote>>>>();

  return {
    baseCode,
    async convert(p: { currencyCode: string; amount: string; time: Date }): Promise<string | null> {
      // Without a base currency there is nothing to convert to, so the mirror equals the amount itself.
      if (!baseCode) return normalizeMoney(p.amount);
      const day = p.time.toISOString().slice(0, 10);
      const key = `${p.currencyCode}|${day}`;
      if (!quotes.has(key)) quotes.set(key, find(p.currencyCode, baseCode, day));
      const quote = await quotes.get(key)!;
      if (!quote) return null;
      return normalizeMoney(new Big(p.amount).times(quote.rate).round(decimals).toFixed());
    },
  };
}

/**
 * Converts amounts into the user's base currency at the rate of the day they happened, rounded to the base
 * currency's decimals. Quotes are looked up once per currency and day, so converting a long history stays cheap.
 * Without a base currency the amount is returned as it is; without a stored quote the result is `null`.
 */
export async function refConverter(db: Db, userId: string, isDemo?: boolean) {
  const { baseCode, decimals } = await baseCurrency(db, userId);
  const scope = await rateScope(db, userId, isDemo);
  return converterWith(baseCode, decimals, (base, quote, day) => findRate(db, base, quote, day, scope));
}

/**
 * Like `refConverter`, for converting many amounts in `currencyCodes`: every needed quote is loaded up front, one
 * query per currency, so the number of D1 calls does not depend on how many days are converted.
 */
export async function refConverterFor(db: Db, userId: string, currencyCodes: Iterable<string>, isDemo?: boolean) {
  const { baseCode, decimals } = await baseCurrency(db, userId);
  if (!baseCode) return converterWith(null, decimals, async () => null);
  return refConverterInBase(db, { baseCode, decimals }, currencyCodes, await rateScope(db, userId, isDemo));
}

/**
 * Fixture quotes are visible to demo accounts only. A caller that has the session passes `isDemo`; without it the
 * account is looked up.
 */
export async function rateScope(db: Db, userId: string, isDemo?: boolean): Promise<RateScope> {
  return { includeSample: isDemo ?? (await isDemoUserId(db, userId)) };
}

/** Like `refConverterFor` for a base currency that is given instead of read from the user's settings. */
export async function refConverterInBase(
  db: Db,
  base: { baseCode: string; decimals: number },
  currencyCodes: Iterable<string>,
  scope: RateScope = {},
) {
  const table = await rateTable(db, currencyCodes, base.baseCode, scope);
  return converterWith(base.baseCode, base.decimals, (from, quote, day) => table.find(from, quote, day));
}

/**
 * The value of `amount` (in `currencyCode`) in the user's base currency on the day of `time`. Used when the
 * client does not send a `refAmount`; a missing exchange rate is a validation error, which asks for one unless the
 * caller's request has no such field (`acceptsRefAmount: false`).
 */
export async function computeRefAmount(
  db: Db,
  p: { userId: string; currencyCode: string; amount: string; time: Date },
  { acceptsRefAmount = true }: { acceptsRefAmount?: boolean } = {},
): Promise<string> {
  const { baseCode, convert } = await refConverter(db, p.userId);
  const ref = await convert(p);
  if (ref === null) {
    const day = p.time.toISOString().slice(0, 10);
    const hint = acceptsRefAmount ? '; send refAmount' : '';
    throw new ValidationError(`no exchange rate ${p.currencyCode}/${baseCode} on or before ${day}${hint}`);
  }
  return ref;
}
