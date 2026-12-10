import { z } from 'zod';

import { MONTH_PATTERN } from './budgets';
import { reportBucketCount, type ReportRange } from './report-range';

const currentMonth = () => new Date().toISOString().slice(0, 7);

const monthText = z.string().regex(MONTH_PATTERN, 'must be YYYY-MM');
const month = monthText.default(currentMonth);

/** The most calendar years a range may touch: the longest range any report takes (500 buckets by year). */
const MAX_RANGE_YEARS = 500;

/** One month (the current one by default), or the days of a report range from `from` to `to`. */
export const spendingByCategoryQuery = z
  .object({ month: monthText.optional(), from: z.iso.date().optional(), to: z.iso.date().optional() })
  .transform((query, ctx): { month: string } | ReportRange => {
    const { from, to } = query;
    const refuse = (path: 'month' | 'from' | 'to', message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
      return z.NEVER;
    };
    if (from === undefined && to === undefined) return { month: query.month ?? currentMonth() };
    if (query.month !== undefined) return refuse('month', 'give either month or from and to');
    if (from === undefined) return refuse('from', 'from is required with to');
    if (to === undefined) return refuse('to', 'to is required with from');
    if (from > to) return refuse('from', 'from must not be after to');
    if (reportBucketCount({ from, to }, 'year') > MAX_RANGE_YEARS) {
      return refuse('to', `the range must not cover more than ${MAX_RANGE_YEARS} calendar years`);
    }
    return { from, to };
  });

export const categoryMonthlyQuery = z.object({
  month,
  months: z.coerce.number().int().min(2).max(24).default(6),
});

/** A category's spending in the month and the one before, in the base currency. */
export interface CategorySpendingDto {
  /** `null` is spending without a category. */
  categoryId: string | null;
  /** Net spending (expenses minus categorised income), never below 0, as a decimal string. */
  amount: string;
  previousAmount: string;
}

/** GET /api/analytics/spending-by-category?month= */
export interface SpendingByCategoryDto {
  month: string;
  previousMonth: string;
  currencyCode: string | null;
  /** Decimal strings in the base currency; each equals the sum of its column below. */
  total: string;
  previousTotal: string;
  /** Assigned categories (not rolled up) with spending in at least one of the two months, largest `amount` first,
   *  then largest `previousAmount`. */
  categories: CategorySpendingDto[];
}

/** GET /api/analytics/spending-by-category?from=&to=: the same figures over a report range and its previous range. */
export interface SpendingByCategoryRangeDto extends Omit<SpendingByCategoryDto, 'month' | 'previousMonth'> {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
}

/** GET /api/analytics/spending-by-category/monthly?month=&months= */
export interface CategoryMonthlyDto {
  /** Oldest first, ending at the requested month. */
  months: string[];
  currencyCode: string | null;
  /** `top`: the user has no watched categories (or none of them exists any more), so the server chose the root
   *  categories with the most spending in the window; `chosen`: the user's watched categories that still exist, in
   *  their stored order (preference `watchedCategoryIds`). */
  selection: 'top' | 'chosen';
  categories: { categoryId: string; series: { month: string; amount: string }[] }[];
}
