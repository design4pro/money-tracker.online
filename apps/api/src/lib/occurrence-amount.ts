import Big from 'big.js';
import { eq } from 'drizzle-orm';

import { normalizeMoney, schema } from '@mt/db';

import type { Db } from './db';
import { rateTable, type RateTable } from './rates';
import { accountCurrency, rateScope } from './ref-amount';

/**
 * What recording the occurrence on `day` writes without an entered amount, in the account's currency: the rule's amount
 * as it is if the rule is in that currency, else converted at the rate of that day and rounded half up to the account
 * currency's decimals. Null without a rate. `rates` must hold the rule's currency against the account's.
 */
export async function expectedOccurrenceAmount(
  rule: { amount: string; currencyCode: string | null },
  account: { code: string; decimals: number },
  day: string,
  rates: RateTable,
): Promise<string | null> {
  if (!rule.currencyCode || rule.currencyCode === account.code) return rule.amount;
  const quote = await rates.find(rule.currencyCode, account.code, day);
  if (!quote) return null;
  return normalizeMoney(new Big(rule.amount).times(quote.rate).round(account.decimals, Big.roundHalfUp).toFixed());
}

/**
 * `expectedOccurrenceAmount` for the occurrences of one rule: its account's currency and the rates are read here, once,
 * however many days are asked for. A rule in its account's currency reads no rates.
 */
export async function occurrenceAmounts(
  db: Db,
  userId: string,
  rule: typeof schema.recurringPayments.$inferSelect,
  isDemo?: boolean,
) {
  const code = await accountCurrency(db, userId, rule.accountId);
  const c = schema.currencies;
  const [currency] = await db.select({ decimals: c.decimals }).from(c).where(eq(c.code, code));
  const account = { code, decimals: currency?.decimals ?? 2 };
  const foreign = rule.currencyCode && rule.currencyCode !== code ? [rule.currencyCode] : [];
  const scope = foreign.length > 0 ? await rateScope(db, userId, isDemo) : {};
  const rates = await rateTable(db, foreign, code, scope);
  return { account, expectedOn: (day: string) => expectedOccurrenceAmount(rule, account, day, rates) };
}
