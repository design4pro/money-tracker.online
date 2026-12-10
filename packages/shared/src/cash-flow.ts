import Big from 'big.js';
import { z } from 'zod';

import { percentOf } from './budget-pace';
import { reportRangeQuery, type ReportGranularity } from './report-range';

/** The accounts a report is narrowed to, comma separated; accounts that do not count in statistics add nothing. */
export const accountIds = z
  .string()
  .transform((value) => {
    const ids = value.split(',').filter(Boolean);
    return ids.length > 0 ? ids : undefined;
  })
  .optional();

export const cashFlowQuery = reportRangeQuery.safeExtend({ accountIds });

/** Income and expense are gross; amounts are decimal strings in the base currency. */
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
