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
  /** More is in use than the limit allows, from the amounts, not the rounded share: 1000.01 of 1000 is over. */
  over: boolean;
}

/**
 * What is in use of a credit line: the balance below zero, or nothing. With `creditLimit` (the balance is entered as
 * the credit still available) it is the limit less the balance, and nothing when more than the limit is available.
 */
export function creditUsed(balance: string, creditLimit?: string): string {
  if (creditLimit !== undefined) {
    const used = new Big(creditLimit).minus(balance);
    return used.lt(0) ? '0' : used.toFixed();
  }
  const value = new Big(balance);
  return value.lt(0) ? value.neg().toFixed() : '0';
}

/** Used as a percent of the limit, rounded half up to one decimal and not capped; null without a limit. */
export function utilizationShare(used: string, limit: string): number | null {
  const whole = new Big(limit);
  return whole.lte(0) ? null : percentOf(new Big(used), whole);
}

/** Whether more is in use than a limit above 0 allows; exactly the limit is not over it. */
export function overLimit(used: string, limit: string): boolean {
  const whole = new Big(limit);
  return whole.gt(0) && new Big(used).gt(whole);
}

/** Below 40% low, below 70% medium, else high. */
export function utilizationBand(share: number): UtilizationBand {
  return share < 40 ? 'low' : share < 70 ? 'medium' : 'high';
}

/**
 * One row per active account counted in statistics that has a credit limit, in its own currency, by share (highest
 * first), then by name. With `includeCreditLimit` each balance is read as the credit still available.
 */
export function creditRows(accounts: AccountDto[], includeCreditLimit = false): CreditRow[] {
  return accounts
    .filter((a) => a.status === 'active' && !a.excludeFromStats && new Big(a.creditLimit).gt(0))
    .map((account) => {
      const used = creditUsed(account.currentBalance, includeCreditLimit ? account.creditLimit : undefined);
      const share = utilizationShare(used, account.creditLimit);
      return {
        account,
        used,
        limit: account.creditLimit,
        available: new Big(account.creditLimit).minus(used).toFixed(),
        share,
        band: utilizationBand(share ?? 0),
        over: overLimit(used, account.creditLimit),
      };
    })
    .sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || a.account.name.localeCompare(b.account.name));
}

/** The rows' totals in the base currency, from the base-currency mirrors; no share when the limits add up to 0. */
export function creditTotal(
  rows: CreditRow[],
  includeCreditLimit = false,
): {
  used: string;
  limit: string;
  available: string;
  share: number | null;
  over: boolean;
} {
  let used = new Big(0);
  let limit = new Big(0);
  for (const { account } of rows) {
    used = used.plus(creditUsed(account.refCurrentBalance, includeCreditLimit ? account.refCreditLimit : undefined));
    limit = limit.plus(account.refCreditLimit);
  }
  return {
    used: used.toFixed(),
    limit: limit.toFixed(),
    available: limit.minus(used).toFixed(),
    share: utilizationShare(used.toFixed(), limit.toFixed()),
    over: overLimit(used.toFixed(), limit.toFixed()),
  };
}
