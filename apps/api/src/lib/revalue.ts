import { and, eq, inArray } from 'drizzle-orm';

import { schema } from '@mt/db';
import { applyRevalue } from '@mt/ledger';

import { creditLimitInBase } from './credit-limit';
import type { Db } from './db';
import { refConverter } from './ref-amount';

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
  const converter = await refConverter(db, userId);
  const { convert } = converter;
  const now = new Date();
  const accounts = await db.select().from(schema.accounts).where(eq(schema.accounts.userId, userId));
  const t = schema.transactions;
  let skipped = 0;

  for (const account of accounts) {
    const rows = await db
      .select()
      .from(t)
      .where(and(eq(t.accountId, account.id), eq(t.userId, userId)));

    // The expense leg of a transfer defines its value; an income leg looks it up by transfer id.
    const transferIds = [...new Set(rows.flatMap((r) => (r.transferId ? [r.transferId] : [])))];
    const sources = new Map<string, { amount: string; currencyCode: string }>();
    for (let i = 0; i < transferIds.length; i += 50) {
      const legs = await db
        .select()
        .from(t)
        .where(and(eq(t.userId, userId), eq(t.type, 'expense'), inArray(t.transferId, transferIds.slice(i, i + 50))));
      for (const leg of legs) if (leg.transferId) sources.set(leg.transferId, leg);
    }

    const refAmounts: Record<string, string> = {};
    for (const row of rows) {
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
