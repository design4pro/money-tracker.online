import { z } from 'zod';

import { MONTH_PATTERN } from './budgets';

const month = z
  .string()
  .regex(MONTH_PATTERN, 'must be YYYY-MM')
  .default(() => new Date().toISOString().slice(0, 7));

export const spendingByCategoryQuery = z.object({ month });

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
