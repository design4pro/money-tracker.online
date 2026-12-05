import Big from 'big.js';
import { eq } from 'drizzle-orm';

import { schema } from '@mt/db';

import { creditLimitInBase, missingLimitRate } from './credit-limit';
import type { Db } from './db';
import { computeRefAmount, refConverter } from './ref-amount';

export interface CreateAccountInput {
  name: string;
  currencyCode: string;
  category: (typeof schema.ACCOUNT_CATEGORIES)[number];
  initialBalance: string;
  /** The opening balance in the base currency; priced at today's rate when omitted. */
  refInitialBalance?: string;
  creditLimit: string;
  /** The credit limit in the base currency; priced at today's rate when omitted. */
  refCreditLimit?: string;
  excludeFromStats: boolean;
}

/**
 * Inserts an account whose balance equals its opening balance. The opening balance and the credit limit are priced
 * in the base currency that is current when this runs. Must run inside the user's ledger writer (`LedgerDO`), so a
 * revaluation cannot slip between pricing and insert. Returns the new id.
 */
export async function createAccount(db: Db, userId: string, input: CreateAccountInput): Promise<string> {
  // Without a base currency there is nothing to convert to, so the mirror equals the account's own value.
  const [settings] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  const baseCurrency = settings?.baseCurrencyCode ?? null;
  const needsConversion = baseCurrency !== null && baseCurrency !== input.currencyCode;
  // An opening balance of 0 is 0 in any currency, so it needs no rate, like a credit limit of 0.
  const refInitial =
    input.refInitialBalance ??
    (needsConversion && !new Big(input.initialBalance).eq(0)
      ? await computeRefAmount(db, {
          userId,
          currencyCode: input.currencyCode,
          amount: input.initialBalance,
          time: new Date(),
        })
      : input.initialBalance);
  const now = new Date();
  const refCreditLimit =
    input.refCreditLimit ??
    (needsConversion
      ? ((await creditLimitInBase(await refConverter(db, userId), {
          currencyCode: input.currencyCode,
          creditLimit: input.creditLimit,
          time: now,
        })) ?? missingLimitRate(input.currencyCode, baseCurrency, now, '; send refCreditLimit'))
      : input.creditLimit);

  const [created] = await db
    .insert(schema.accounts)
    .values({
      userId,
      name: input.name,
      category: input.category,
      currencyCode: input.currencyCode,
      initialBalance: input.initialBalance,
      currentBalance: input.initialBalance,
      refInitialBalance: refInitial,
      refCurrentBalance: refInitial,
      creditLimit: input.creditLimit,
      refCreditLimit,
      excludeFromStats: input.excludeFromStats,
    })
    .returning({ id: schema.accounts.id });
  return created!.id;
}
