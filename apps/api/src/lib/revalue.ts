import { and, eq, inArray } from 'drizzle-orm';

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

/** What one account's revalue did: it converted the account, or found the base currency is not the expected one. */
export type RevalueAccountResult = { status: 'done'; skipped: number } | { status: 'dropped' };

/**
 * Recomputes one account's base-currency mirror in `baseCurrencyCode`, at the rates of each transaction's day; a
 * credit limit is priced at the newest rate. An income leg of a transfer takes the value of the source leg's amount,
 * wherever that leg lives. Writes nothing and answers `dropped` when the base currency saved in D1 is another one;
 * a removed account is `done` with nothing skipped. Safe to repeat, and its D1 calls do not grow with the number of
 * transactions. Must run inside the user's ledger writer (`LedgerDO`).
 */
export async function revalueAccount(
  db: Db,
  d1: D1Database,
  userId: string,
  accountId: string,
  baseCurrencyCode: string,
): Promise<RevalueAccountResult> {
  const t = schema.transactions;
  const [[account], rows, legs] = await Promise.all([
    db
      .select()
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, userId))),
    db
      .select()
      .from(t)
      .where(and(eq(t.accountId, accountId), eq(t.userId, userId))),
    db
      .select({ transferId: t.transferId, amount: t.amount, currencyCode: t.currencyCode })
      .from(t)
      .where(
        and(
          eq(t.userId, userId),
          eq(t.type, 'expense'),
          inArray(
            t.transferId,
            db
              .select({ id: t.transferId })
              .from(t)
              .where(and(eq(t.accountId, accountId), eq(t.userId, userId), eq(t.type, 'income'))),
          ),
        ),
      ),
  ]);

  const currencies = new Set([
    ...(account ? [account.currencyCode] : []),
    ...rows.map((row) => row.currencyCode),
    ...legs.map((leg) => leg.currencyCode),
  ]);
  const converter = await refConverterFor(db, userId, currencies);
  if (converter.baseCode !== baseCurrencyCode) return { status: 'dropped' };
  if (!account) return { status: 'done', skipped: 0 };

  const sources = new Map<string, { amount: string; currencyCode: string }>();
  for (const leg of legs) if (leg.transferId) sources.set(leg.transferId, leg);

  let skipped = 0;
  const refAmounts: Record<string, string> = {};
  for (const row of rows) {
    const source = (row.type === 'income' && row.transferId && sources.get(row.transferId)) || row;
    const ref = await converter.convert({ currencyCode: source.currencyCode, amount: source.amount, time: row.time });
    if (ref === null) skipped++;
    else refAmounts[row.id] = ref;
  }
  const refInitial = await converter.convert({
    currencyCode: account.currencyCode,
    amount: account.initialBalance,
    time: account.createdAt,
  });
  if (refInitial === null) skipped++;
  const refLimit = await creditLimitInBase(converter, {
    currencyCode: account.currencyCode,
    creditLimit: account.creditLimit,
    time: new Date(),
  });
  if (refLimit === null) skipped++;
  await applyRevalue(d1, {
    userId,
    accountId,
    refInitialBalance: refInitial ?? account.refInitialBalance,
    refCreditLimit: refLimit ?? account.refCreditLimit,
    refAmounts,
  });
  return { status: 'done', skipped };
}
