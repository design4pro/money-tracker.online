import Big from 'big.js';

import { percentOf } from './budget-pace';
import { accountIdsParam, reportRangeQuery, type ReportGranularity } from './report-range';

export const cashFlowQuery = reportRangeQuery.safeExtend({ accountIds: accountIdsParam });

/** Income and expense are not netted per category, but linked refunds are netted; amounts are decimal strings in the base currency. */
export interface CashFlowAmounts {
  income: string;
  expense: string;
  net: string;
}

export interface CashFlowPeriodDto extends CashFlowAmounts {
  /** The first and last day of the bucket that lie inside the range. */
  periodStart: string;
  periodEnd: string;
}

export interface CashFlowTotalsDto extends CashFlowAmounts {
  /** Net as a percentage of income, to one decimal; null when there is no income. */
  savingsRate: number | null;
}

/** GET /api/analytics/cash-flow */
export interface CashFlowDto {
  from: string;
  to: string;
  granularity: ReportGranularity;
  currencyCode: string | null;
  periods: CashFlowPeriodDto[];
  totals: CashFlowTotalsDto;
  previousFrom: string;
  previousTo: string;
  previousTotals: CashFlowTotalsDto;
}

export function savingsRate(income: Big, net: Big): number | null {
  return income.gt(0) ? percentOf(net, income) : null;
}
