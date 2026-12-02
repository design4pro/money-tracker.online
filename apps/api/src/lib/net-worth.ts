import Big from 'big.js';

export interface WorthAccount {
  id: string;
  /** The base-currency balance before the first real transaction. */
  refInitialBalance: string;
  createdAt: Date;
}

export interface WorthBalance {
  accountId: string;
  /** `YYYY-MM-DD` (UTC); the end-of-day base-currency balance. */
  date: string;
  amount: string;
}

/**
 * Total base-currency balance of the accounts at the end of each given day (`YYYY-MM-DD`, any order). An account
 * counts on a day with its latest balance on or before it, or its initial balance before its first transaction;
 * an account created after the day and without any transaction by then is not counted yet.
 */
export function netWorthAt(
  accounts: readonly WorthAccount[],
  balances: readonly WorthBalance[],
  days: readonly string[],
): string[] {
  const byAccount = new Map<string, WorthBalance[]>();
  for (const row of balances) byAccount.set(row.accountId, [...(byAccount.get(row.accountId) ?? []), row]);
  for (const rows of byAccount.values()) rows.sort((a, b) => a.date.localeCompare(b.date));

  return days.map((day) => {
    let total = new Big(0);
    for (const account of accounts) {
      const rows = byAccount.get(account.id) ?? [];
      const latest = rows.filter((row) => row.date <= day).at(-1);
      if (latest) total = total.plus(latest.amount);
      else if (account.createdAt.toISOString().slice(0, 10) <= day) total = total.plus(account.refInitialBalance);
    }
    return total.toFixed();
  });
}
