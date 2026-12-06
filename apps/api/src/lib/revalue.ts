import { eq } from 'drizzle-orm';

import { schema } from '@mt/db';
import { applyRevalue } from '@mt/ledger';

import { creditLimitInBase } from './credit-limit';
import type { Db } from './db';
import { refConverterFor } from './ref-amount';

export interface RevalueResult {
  accounts: number;
  /**
   * Values without an exchange rate (transactions on their day, opening balances on the account's first day,
   * credit limits today); they keep their old base-currency value.
   */
  skipped: number;
}

/**
 * Recomputes the base-currency mirror of all of a user's accounts at the rates of each transaction's day, after
 * the base currency changed; a credit limit is priced at the newest rate, as it is when set. Both legs of a
 * transfer take the value of the amount that left the source account. Must run inside the user's ledger writer
 * (`LedgerDO`).
 */
export async function revalueUser(db: Db, d1: D1Database, userId: string): Promise<RevalueResult> {
  const t = schema.transactions;
  const [accounts, all] = await Promise.all([
    db.select().from(schema.accounts).where(eq(schema.accounts.userId, userId)),
    db.select().from(t).where(eq(t.userId, userId)),
  ]);

  // Every quote is loaded once per currency, so the queries below do not grow with the number of days.
  const currencies = new Set([...accounts.map((a) => a.currencyCode), ...all.map((r) => r.currencyCode)]);
  const converter = await refConverterFor(db, userId, currencies);
  const { convert } = converter;
  const now = new Date();
  let skipped = 0;

  // The expense leg of a transfer defines its value; an income leg looks it up by transfer id.
  const sources = new Map<string, { amount: string; currencyCode: string }>();
  const byAccount = new Map<string, typeof all>();
  for (const row of all) {
    if (row.transferId && row.type === 'expense') sources.set(row.transferId, row);
    const rows = byAccount.get(row.accountId) ?? [];
    rows.push(row);
    byAccount.set(row.accountId, rows);
  }

  for (const account of accounts) {
    const refAmounts: Record<string, string> = {};
    for (const row of byAccount.get(account.id) ?? []) {
      const source = (row.transferId && sources.get(row.transferId)) || row;
      const ref = await convert({ currencyCode: source.currencyCode, amount: source.amount, time: row.time });
      if (ref === null) skipped++;
      else refAmounts[row.id] = ref;
    }

    const refInitial = await convert({
      currencyCode: account.currencyCode,
      amount: account.initialBalance,
      time: account.createdAt,
    });
    if (refInitial === null) skipped++;
    const refLimit = await creditLimitInBase(converter, {
      currencyCode: account.currencyCode,
      creditLimit: account.creditLimit,
      time: now,
    });
    if (refLimit === null) skipped++;
    await applyRevalue(d1, {
      userId,
      accountId: account.id,
      refInitialBalance: refInitial ?? account.refInitialBalance,
      refCreditLimit: refLimit ?? account.refCreditLimit,
      refAmounts,
    });
  }
  return { accounts: accounts.length, skipped };
}
