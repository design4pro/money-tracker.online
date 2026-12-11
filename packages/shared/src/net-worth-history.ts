import Big from 'big.js';

import type { AccountCategory } from './accounts';
import { percentOf } from './budget-pace';
import type { ReportGranularity } from './report-range';

/** The two sides of net worth. */
export type NetWorthSide = 'assets' | 'liabilities';

export interface NetWorthPointDto {
  /** The last day of the bucket that lies inside the range, `YYYY-MM-DD` (UTC). */
  date: string;
  /** Net worth at the end of that day, a decimal string in the base currency. */
  netWorth: string;
  /** The own funds of the accounts, loans aside, that are at or above 0 that day. `assets + liabilities = netWorth`. */
  assets: string;
  /** The own funds of the loan accounts and of the accounts below 0 that day; negative when money is owed. */
  liabilities: string;
  /** The own funds per account category, both sides netted; only categories with an account on that day. */
  byCategory: Partial<Record<AccountCategory, string>>;
  /**
   * The same own funds per side, so a category with accounts on both sides keeps both figures: each side's categories
   * add up to that side's total. Only categories with an account on that side that day.
   */
  byCategoryBySide: Record<NetWorthSide, Partial<Record<AccountCategory, string>>>;
}

/** GET /api/analytics/net-worth-history */
export interface NetWorthHistoryDto {
  from: string;
  /** Effective last day, capped at today. */
  to: string;
  granularity: ReportGranularity;
  currencyCode: string | null;
  /** One per bucket, oldest first; empty when `from` is after today. */
  points: NetWorthPointDto[];
  /** The last point minus the first; "0" when there are no points. */
  change: string;
  /** `change` as a whole percentage of the first point's size; null when the first point is 0 or there is none. */
  changePercent: number | null;
}

/**
 * How much a figure changed against an earlier one, as a whole percentage of the earlier figure's size, so a rise is
 * positive even from a negative figure. Null when the earlier figure is 0.
 */
export function wholePercentChange(current: Big, previous: Big): number | null {
  return previous.eq(0) ? null : percentOf(current.minus(previous), previous.abs(), 0);
}
