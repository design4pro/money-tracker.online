import Big from 'big.js';

/** Whole percent (0 to 100) of `amount` relative to `max`, for the width of a bar. Both are decimal strings. */
export function barPercent(amount: string, max: string): number {
  const top = new Big(max);
  if (top.lte(0)) return 0;
  const share = new Big(amount).abs().div(top).times(100).round(0, Big.roundHalfUp);
  return Math.min(100, share.toNumber());
}

/** The largest of some decimal strings, "0" when there are none. */
export function largest(values: string[]): string {
  return values.reduce((max, value) => (new Big(value).gt(max) ? value : max), '0');
}
