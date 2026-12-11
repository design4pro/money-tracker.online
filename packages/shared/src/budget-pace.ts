// Follows MoneyMatter's budget plans (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';

import { monthBounds } from './budgets';

/** Spending ahead of the expected share by more than this many percentage points is `ahead`. */
export const PACE_TOLERANCE = 15;
/** How many earlier months the usual pace looks at, and how many of them must have net spending. */
export const PACE_HISTORY_MONTHS = 3;
const MIN_HISTORY_MONTHS = 2;

/** Net spending of one earlier month: expense positive, refunds negative, by day of the month (1-based). */
export interface MonthSpend {
  days: number;
  spend: { day: number; amount: string }[];
}

export type PaceBasis = 'history' | 'elapsed';
export type PaceState = 'ok' | 'ahead' | 'over';

export interface BudgetPaceDto {
  /** Elapsed days, today included; 0 before the month starts, `days` once it is over. */
  day: number;
  days: number;
  daysLeft: number;
  /** One decimal; `null` when nothing is funded and nothing was spent. */
  spentPercent: number | null;
  /** One decimal; `null` when no line is funded. */
  expectedPercent: number | null;
  basis: PaceBasis;
  state: PaceState | null;
}

const ZERO = new Big(0);
const ONE = new Big(1);

/** `part / whole` as a percentage rounded half up, to one decimal unless `decimals` says otherwise. */
export function percentOf(part: Big, whole: Big, decimals = 1): number {
  // oxlint-disable-next-line mt/money-no-float -- a rounded share for display, not an amount
  return Number(part.div(whole).times(100).round(decimals, Big.roundHalfUp).toFixed());
}

const median = (values: Big[]): Big => {
  const sorted = [...values].sort((a, b) => a.cmp(b));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : sorted[mid - 1]!.plus(sorted[mid]!).div(2);
};

/**
 * The usual share (0..1) of a month's net spending made by day `day` of `days`: the median over the earlier months
 * that had net spending above 0, each cut at day `ceil(day / days * its own length)` (integer arithmetic, so a whole
 * day never rounds up). `null` with fewer than 2 such months.
 */
export function historyShare({ months, day, days }: { months: MonthSpend[]; day: number; days: number }): Big | null {
  const shares = months.flatMap((month) => {
    const total = month.spend.reduce((sum, entry) => sum.plus(entry.amount), ZERO);
    if (total.lte(0)) return [];
    const throughDay = Math.ceil((day * month.days) / days);
    const spent = month.spend
      .filter((entry) => entry.day <= throughDay)
      .reduce((sum, entry) => sum.plus(entry.amount), ZERO);
    const share = spent.div(total);
    return [share.lt(0) ? ZERO : share.gt(1) ? ONE : share];
  });
  return shares.length >= MIN_HISTORY_MONTHS ? median(shares) : null;
}

const positive = (value: string) => (new Big(value).gt(0) ? new Big(value) : ZERO);

const funded = (line: { assigned: string; carriedIn: string }) =>
  positive(line.carriedIn).plus(positive(line.assigned));

/**
 * The spending pace of a month. Funding is the positive carried-in plus the positive assigned. In the current month
 * each funded line's expected share is its usual share from `history` (by line id) when it has one, else the share of
 * the month elapsed; the month's is the funding-weighted mean. Past months count every day, future months none.
 */
export function budgetPace({
  lines,
  totals,
  month,
  today,
  history,
}: {
  lines: { id: string; assigned: string; carriedIn: string }[];
  totals: { assigned: string; carriedIn: string; spent: string; remaining: string };
  month: string;
  today: Date;
  history: Record<string, MonthSpend[]>;
}): BudgetPaceDto {
  const days = Math.round((monthBounds(month).end.getTime() - monthBounds(month).start.getTime()) / 86_400_000);
  const current = today.toISOString().slice(0, 7);
  const day = month < current ? days : month > current ? 0 : today.getUTCDate();

  const fundedTotal = funded(totals);
  const spent = positive(totals.spent);
  const spentPercent = fundedTotal.gt(0) ? percentOf(spent, fundedTotal) : spent.gt(0) ? 100 : null;

  let weighted = ZERO;
  let weight = ZERO;
  let usedHistory = false;
  for (const line of lines) {
    const lineFunded = funded(line);
    if (lineFunded.lte(0)) continue;
    const usual = month === current ? historyShare({ months: history[line.id] ?? [], day, days }) : null;
    usedHistory ||= usual !== null;
    weighted = weighted.plus(lineFunded.times(usual ?? new Big(day).div(days)));
    weight = weight.plus(lineFunded);
  }
  const expectedPercent = weight.gt(0) ? percentOf(weighted, weight) : null;

  const state: PaceState | null = new Big(totals.remaining).lt(0)
    ? 'over'
    : spentPercent === null || expectedPercent === null
      ? null
      : new Big(spentPercent).minus(expectedPercent).gt(PACE_TOLERANCE)
        ? 'ahead'
        : 'ok';
  return {
    day,
    days,
    daysLeft: days - day,
    spentPercent,
    expectedPercent,
    basis: usedHistory ? 'history' : 'elapsed',
    state,
  };
}
