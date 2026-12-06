import Big from 'big.js';

/** The sum of some decimal strings, as a decimal string; "0" when there are none. */
export function sumDecimals(values: string[]): string {
  return values.reduce((sum, value) => sum.plus(value), new Big(0)).toString();
}

/**
 * The share of the month's income that was kept: net ÷ income × 100, rounded half up to one decimal. Null when there
 * was no income, since a share of nothing has no meaning.
 */
export function savingsRate(income: string, net: string): number | null {
  const base = new Big(income);
  if (base.lte(0)) return null;
  return new Big(net).div(base).times(100).round(1, Big.roundHalfUp).toNumber();
}

/**
 * How much a figure changed against the one before it, in percent of the earlier figure's size: (current − previous)
 * ÷ |previous| × 100, rounded half up to one decimal. A rise is positive even from a negative figure. Null when the
 * earlier figure is 0.
 */
export function percentChange(current: string, previous: string): number | null {
  const before = new Big(previous);
  if (before.eq(0)) return null;
  return new Big(current).minus(before).div(before.abs()).times(100).round(1, Big.roundHalfUp).toNumber();
}

/** A spending figure against the previous month's: a percent, `New`, or nothing to compare. */
export type SpendingChange = { percent: number } | { isNew: true } | null;

/**
 * How this month's spending compares with last month's (both zero or more): the percent of last month when anything
 * was spent then (−100 when nothing was spent this month), `New` when only this month has spending, and nothing when
 * neither has.
 */
export function spendingChange(current: string, previous: string): SpendingChange {
  const percent = percentChange(current, previous);
  if (percent !== null) return { percent };
  return new Big(current).gt(0) ? { isNew: true } : null;
}
