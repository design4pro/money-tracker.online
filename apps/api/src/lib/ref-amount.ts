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
 * The value of `amount` (in `currencyCode`) in the user's base currency on the day of `time`, rounded to the
 * base currency's decimals (or `amount` itself while no base currency is set). Used when the client does not send
 * a `refAmount`.
 */
export async function computeRefAmount(
  db: Db,
  p: { userId: string; currencyCode: string; amount: string; time: Date },
): Promise<string> {
  const [settings] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, p.userId));
  const baseCode = settings?.baseCurrencyCode;
  // Without a base currency there is nothing to convert to, so the mirror equals the amount itself.
  if (!baseCode) return normalizeMoney(p.amount);

  const [base] = await db.select().from(schema.currencies).where(eq(schema.currencies.code, baseCode));
  const day = p.time.toISOString().slice(0, 10);
  const quote = await findRate(db, p.currencyCode, baseCode, day);
  if (!quote) {
    throw new ValidationError(`no exchange rate ${p.currencyCode}/${baseCode} on or before ${day}; send refAmount`);
  }
  const ref = new Big(p.amount).times(quote.rate).round(base?.decimals ?? 2);
  return normalizeMoney(ref.toFixed());
}
