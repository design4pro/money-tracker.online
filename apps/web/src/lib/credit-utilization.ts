import Big from 'big.js';
import { percentOf } from '~/lib/budget-progress';

import type { AccountDto } from '@mt/shared';

// The rules follow MoneyMatter's credit utilization widget (AGPL-3.0, see NOTICE.md).

export type UtilizationBand = 'low' | 'medium' | 'high';

export interface CreditRow {
  account: AccountDto;
  /** Decimal strings in the account's currency. */
  used: string;
  limit: string;
  /** Limit less used; below 0 over the limit. */
  available: string;
  share: number | null;
  band: UtilizationBand;
}

/** What is in use of a credit line: the balance below zero, or nothing. */
export function creditUsed(balance: string): string {
  const value = new Big(balance);
  return value.lt(0) ? value.neg().toFixed() : '0';
}

/** Used as a percent of the limit, rounded half up to one decimal and not capped; null without a limit. */
export function utilizationShare(used: string, limit: string): number | null {
  const whole = new Big(limit);
  return whole.lte(0) ? null : percentOf(new Big(used), whole);
}

/** Below 40% low, below 70% medium, else high. */
export function utilizationBand(share: number): UtilizationBand {
  return share < 40 ? 'low' : share < 70 ? 'medium' : 'high';
}

/**
 * One row per active account counted in statistics that has a credit limit, in its own currency, by share (highest
 * first), then by name.
 */
export function creditRows(accounts: AccountDto[]): CreditRow[] {
  return accounts
    .filter((a) => a.status === 'active' && !a.excludeFromStats && new Big(a.creditLimit).gt(0))
    .map((account) => {
      const used = creditUsed(account.currentBalance);
      const share = utilizationShare(used, account.creditLimit);
      return {
        account,
        used,
        limit: account.creditLimit,
        available: new Big(account.creditLimit).minus(used).toFixed(),
        share,
        band: utilizationBand(share ?? 0),
      };
    })
    .sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || a.account.name.localeCompare(b.account.name));
}

/** The rows' totals in the base currency, from the base-currency mirrors; no share when the limits add up to 0. */
export function creditTotal(rows: CreditRow[]): {
  used: string;
  limit: string;
  available: string;
  share: number | null;
} {
  let used = new Big(0);
  let limit = new Big(0);
  for (const { account } of rows) {
    used = used.plus(creditUsed(account.refCurrentBalance));
    limit = limit.plus(account.refCreditLimit);
  }
  return {
    used: used.toFixed(),
    limit: limit.toFixed(),
    available: limit.minus(used).toFixed(),
    share: utilizationShare(used.toFixed(), limit.toFixed()),
  };
}
