import Big from 'big.js';

export interface WorthAccount {
  id: string;
  /** The base-currency balance before the first real transaction. */
  refInitialBalance: string;
  /** The base-currency credit limit; 0 for an account without one. */
  refCreditLimit?: string;
  createdAt: Date;
}

export interface WorthBalance {
  accountId: string;
  /** `YYYY-MM-DD` (UTC); the end-of-day base-currency balance. */
  date: string;
  amount: string;
}

/** A base-currency balance, less the account's credit limit when `subtract` is on and the limit is above 0. */
export function ownFundsBalance(balance: string, refCreditLimit: string | undefined, subtract: boolean): string {
  const limit = new Big(refCreditLimit ?? 0);
  return subtract && limit.gt(0) ? new Big(balance).minus(limit).toFixed() : balance;
}

/** `YYYY-MM-DD` shifted by `count` days (UTC). */
export function shiftDay(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export interface DailyNetWorth {
  /** The total at the end of the day before `from`. */
  opening: string;
  /** The total at the end of each day from `from` to `to`, oldest first; empty when `from` is after `to`. */
  days: { date: string; balance: string }[];
}

/**
 * Total base-currency balance of the accounts at the end of every day from `from` to `to` (`YYYY-MM-DD`), in one
 * sweep over each account's sorted balance rows. An account counts on a day with its latest balance on or before
 * it, or its initial balance from the day it was created when it has no row yet; before that it is not counted.
 * `opening` is the same total at the end of the day before `from`.
 *
 * With `subtractCreditLimits`, a counted account with a limit above 0 adds its balance less that limit (its own
 * funds). The limit is the current one on every day.
 */
export function dailyNetWorth(
  accounts: readonly WorthAccount[],
  balances: readonly WorthBalance[],
  from: string,
  to: string,
  subtractCreditLimits = false,
): DailyNetWorth {
  const dates: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) dates.push(day);
  const before = shiftDay(from, -1);
  let opening = new Big(0);
  const totals = dates.map(() => new Big(0));

  const byAccount = new Map<string, WorthBalance[]>();
  for (const row of balances) {
    if (row.date > to) continue;
    const rows = byAccount.get(row.accountId);
    if (rows) rows.push(row);
    else byAccount.set(row.accountId, [row]);
  }
  for (const account of accounts) {
    const rows = (byAccount.get(account.id) ?? []).sort((a, b) => a.date.localeCompare(b.date));
    const created = account.createdAt.toISOString().slice(0, 10);
    let next = 0;
    let current: string | undefined;
    // Moves to the end of `day`: the latest row on or before it, else the initial balance once the account exists.
    const advance = (day: string) => {
      while (next < rows.length && rows[next]!.date <= day) current = rows[next++]!.amount;
      if (current === undefined && created <= day) current = account.refInitialBalance;
      return current === undefined
        ? undefined
        : new Big(ownFundsBalance(current, account.refCreditLimit, subtractCreditLimits));
    };
    const start = advance(before);
    if (start) opening = opening.plus(start);
    dates.forEach((day, i) => {
      const value = advance(day);
      if (value) totals[i] = totals[i]!.plus(value);
    });
  }
  return { opening: opening.toFixed(), days: dates.map((date, i) => ({ date, balance: totals[i]!.toFixed() })) };
}

/**
 * Total base-currency balance of the accounts at the end of each given day (any order): `dailyNetWorth` read at
 * those days.
 */
export function netWorthAt(
  accounts: readonly WorthAccount[],
  balances: readonly WorthBalance[],
  days: readonly string[],
  subtractCreditLimits = false,
): string[] {
  if (days.length === 0) return [];
  const sorted = [...days].sort();
  const { days: series } = dailyNetWorth(accounts, balances, sorted[0]!, sorted.at(-1)!, subtractCreditLimits);
  const byDate = new Map(series.map((point) => [point.date, point.balance]));
  return days.map((day) => byDate.get(day)!);
}

/**
 * Each account's own funds at the end of `day`, in the order of `accounts`: the account's latest balance on or before
 * the day, or its initial balance from the day it was created when it has no row yet. An account that does not exist
 * yet is left out. `dailyNetWorth` is the sum of these on every day, with the same rule for credit limits.
 */
export function accountsWorthOn(
  accounts: readonly WorthAccount[],
  balances: readonly WorthBalance[],
  day: string,
  subtractCreditLimits = false,
): { id: string; worth: string }[] {
  const latest = new Map<string, WorthBalance>();
  for (const row of balances) {
    if (row.date > day) continue;
    const seen = latest.get(row.accountId);
    if (!seen || row.date >= seen.date) latest.set(row.accountId, row);
  }
  const result: { id: string; worth: string }[] = [];
  for (const account of accounts) {
    const row = latest.get(account.id);
    const amount = row
      ? row.amount
      : account.createdAt.toISOString().slice(0, 10) <= day
        ? account.refInitialBalance
        : null;
    if (amount === null) continue;
    result.push({ id: account.id, worth: ownFundsBalance(amount, account.refCreditLimit, subtractCreditLimits) });
  }
  return result;
}
