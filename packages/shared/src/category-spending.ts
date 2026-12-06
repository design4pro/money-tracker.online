import { z } from 'zod';

import { MONTH_PATTERN } from './budgets';

/** The most categories one watchlist request may name. */
export const MAX_WATCHED_CATEGORIES = 20;

const month = z
  .string()
  .regex(MONTH_PATTERN, 'must be YYYY-MM')
  .default(() => new Date().toISOString().slice(0, 7));

export const spendingByCategoryQuery = z.object({ month });

/** "a,b,c": trimmed, empty parts dropped, de-duplicated in order; no id left means absent. */
function parseCategoryIds(value: string | undefined): string[] | undefined {
  const ids = [
    ...new Set(
      (value ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  return ids.length > 0 ? ids : undefined;
}

export const categoryMonthlyQuery = z.object({
  month,
  months: z.coerce.number().int().min(2).max(24).default(6),
  categoryIds: z
    .string()
    .optional()
    .transform(parseCategoryIds)
    .pipe(z.array(z.string()).max(MAX_WATCHED_CATEGORIES).optional()),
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

/** GET /api/analytics/spending-by-category/monthly?month=&months=&categoryIds= */
export interface CategoryMonthlyDto {
  /** Oldest first, ending at the requested month. */
  months: string[];
  currencyCode: string | null;
  /** `top`: no ids were sent, so the server chose the root categories with the most spending in the window;
   *  `chosen`: the ids sent, in their order. */
  selection: 'top' | 'chosen';
  categories: { categoryId: string; series: { month: string; amount: string }[] }[];
}
