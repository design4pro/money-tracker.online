import Big from 'big.js';
import { and, eq } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NotFoundError, ValidationError } from '@mt/ledger';

import type { Db } from './db';
import { refConverter } from './ref-amount';

type Converter = Awaited<ReturnType<typeof refConverter>>;

/**
 * A credit limit in the user's base currency at the newest stored rate on or before `time`. A limit of 0 is 0 in
 * any currency, so it needs no rate. Null when the limit is not 0 and no rate is stored.
 */
export function creditLimitInBase(
  converter: Converter,
  p: { currencyCode: string; creditLimit: string; time: Date },
): Promise<string | null> {
  if (new Big(p.creditLimit).eq(0)) return Promise.resolve('0');
  return converter.convert({ currencyCode: p.currencyCode, amount: p.creditLimit, time: p.time });
}

/** The 422 for a limit that cannot be priced in the base currency. */
export function missingLimitRate(currencyCode: string, baseCode: string | null, time: Date, hint = ''): never {
  const day = time.toISOString().slice(0, 10);
  throw new ValidationError(`no exchange rate ${currencyCode}/${baseCode} on or before ${day}${hint}`);
}

/** Account fields that can change together with the credit limit. */
export type AccountFields = Partial<
  Pick<typeof schema.accounts.$inferInsert, 'name' | 'category' | 'status' | 'excludeFromStats'>
>;

/**
 * Sets an account's credit limit, its base-currency value at today's rate and any other `fields`, in one update, so
 * a failure changes nothing. Balances and the account's `version` are left alone. Must run inside the user's ledger
 * writer (`LedgerDO`), so a revaluation cannot overwrite the new value with one priced from the old limit.
 */
export async function setCreditLimit(
  db: Db,
  userId: string,
  input: { accountId: string; creditLimit: string; fields?: AccountFields },
): Promise<void> {
  const a = schema.accounts;
  const owned = and(eq(a.id, input.accountId), eq(a.userId, userId));
  const [account] = await db.select({ currencyCode: a.currencyCode }).from(a).where(owned);
  if (!account) throw new NotFoundError(`account ${input.accountId}`);

  const now = new Date();
  const converter = await refConverter(db, userId);
  const refCreditLimit = await creditLimitInBase(converter, {
    currencyCode: account.currencyCode,
    creditLimit: input.creditLimit,
    time: now,
  });
  if (refCreditLimit === null) missingLimitRate(account.currencyCode, converter.baseCode, now);

  await db
    .update(a)
    .set({ ...input.fields, creditLimit: input.creditLimit, refCreditLimit, updatedAt: now })
    .where(owned);
}
