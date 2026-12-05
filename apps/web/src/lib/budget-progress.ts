import Big from 'big.js';

import type { BudgetLineDto } from '@mt/shared';

// The rules follow MoneyMatter's budget widget (AGPL-3.0, see NOTICE.md).

type Figures = Pick<BudgetLineDto, 'assigned' | 'carriedIn' | 'spent' | 'remaining'>;

export interface LineProgress {
  /** Assigned plus carried in, a decimal string. */
  budget: string;
  /** Spent as a percent of the budget, rounded half up to one decimal; null when the budget is 0 or less. */
  share: number | null;
  /** Less than nothing remains. */
  over: boolean;
}

/** A share of `whole` in percent, rounded half up to one decimal with big.js before it becomes a number. */
export function percentOf(part: Big, whole: Big): number {
  // oxlint-disable-next-line mt/money-no-float -- a percent rounded with big.js first, not money
  return Number(part.div(whole).times(100).round(1, Big.roundHalfUp).toFixed(1));
}

/** How far a budget line (or the month's totals) is spent. Refunds beyond the spending count as 0%. */
export function lineProgress(line: Figures): LineProgress {
  const budget = new Big(line.assigned).plus(line.carriedIn);
  const spent = new Big(line.spent);
  return {
    budget: budget.toFixed(),
    share: budget.lte(0) ? null : percentOf(spent.lt(0) ? new Big(0) : spent, budget),
    over: new Big(line.remaining).lt(0),
  };
}

/** The bar's colour: over the budget, from 80% of it, or fine. */
export function budgetTone({ share, over }: Pick<LineProgress, 'share' | 'over'>): 'income' | 'warning' | 'expense' {
  if (over) return 'expense';
  return share !== null && share >= 80 ? 'warning' : 'income';
}

/**
 * The lines the Dashboard shows: those over their budget first, the most overspent first, then the rest by share,
 * highest first (a line with no share last), ties by name. At most `max`, and how many are left out.
 */
export function dashboardLines(lines: BudgetLineDto[], max = 6): { shown: BudgetLineDto[]; more: number } {
  const ranked = lines.map((line) => ({ line, ...lineProgress(line), remaining: new Big(line.remaining) }));
  ranked.sort((a, b) => {
    if (a.over !== b.over) return a.over ? -1 : 1;
    if (a.over) {
      const byRemaining = a.remaining.cmp(b.remaining);
      if (byRemaining !== 0) return byRemaining;
    } else if (a.share !== b.share) {
      return (b.share ?? -1) - (a.share ?? -1);
    }
    return a.line.name.localeCompare(b.line.name);
  });
  return { shown: ranked.slice(0, max).map((r) => r.line), more: Math.max(0, ranked.length - max) };
}

/**
 * Whether the month has a budget: a line with something assigned or carried in. Every line is listed in every month,
 * so a month nobody budgeted for has lines with nothing assigned.
 */
export function hasBudget(lines: Pick<BudgetLineDto, 'assigned' | 'carriedIn'>[]): boolean {
  return lines.some((line) => !new Big(line.assigned).eq(0) || !new Big(line.carriedIn).eq(0));
}
