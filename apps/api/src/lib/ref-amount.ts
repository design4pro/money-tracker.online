import Big from 'big.js';
import { and, eq } from 'drizzle-orm';

import { normalizeMoney, schema } from '@mt/db';
import { NotFoundError, ValidationError } from '@mt/ledger';

import type { Db } from './db';
import { findRate } from './rates';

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

/**
 * Converts amounts into the user's base currency at the rate of the day they happened, rounded to the base
 * currency's decimals. Quotes are looked up once per currency and day, so converting a long history stays cheap.
 * Without a base currency the amount is returned as it is; without a stored quote the result is `null`.
 */
export async function refConverter(db: Db, userId: string) {
  const [settings] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  const baseCode = settings?.baseCurrencyCode ?? null;
  const [base] = baseCode
    ? await db.select().from(schema.currencies).where(eq(schema.currencies.code, baseCode))
    : [undefined];
  const quotes = new Map<string, Promise<Awaited<ReturnType<typeof findRate>>>>();

  return {
    baseCode,
    async convert(p: { currencyCode: string; amount: string; time: Date }): Promise<string | null> {
      // Without a base currency there is nothing to convert to, so the mirror equals the amount itself.
      if (!baseCode) return normalizeMoney(p.amount);
      const day = p.time.toISOString().slice(0, 10);
      const key = `${p.currencyCode}|${day}`;
      if (!quotes.has(key)) quotes.set(key, findRate(db, p.currencyCode, baseCode, day));
      const quote = await quotes.get(key)!;
      if (!quote) return null;
      return normalizeMoney(
        new Big(p.amount)
          .times(quote.rate)
          .round(base?.decimals ?? 2)
          .toFixed(),
      );
    },
  };
}

/**
 * The value of `amount` (in `currencyCode`) in the user's base currency on the day of `time`. Used when the
 * client does not send a `refAmount`; a missing exchange rate is a validation error.
 */
export async function computeRefAmount(
  db: Db,
  p: { userId: string; currencyCode: string; amount: string; time: Date },
): Promise<string> {
  const { baseCode, convert } = await refConverter(db, p.userId);
  const ref = await convert(p);
  if (ref === null) {
    const day = p.time.toISOString().slice(0, 10);
    throw new ValidationError(`no exchange rate ${p.currencyCode}/${baseCode} on or before ${day}; send refAmount`);
  }
  return ref;
}
