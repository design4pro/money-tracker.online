import Big from 'big.js';
import { formatPercent } from '~/lib/format';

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

/** At most this many categories get their own slice, one per categorical chart colour; the rest are summed into "Other". */
export const MAX_SLICES = 6;

export interface Slice<T> {
  key: string;
  label: string;
  amount: string;
  /** Percent of the total with one decimal, as a number. */
  percent: number;
  /** Index into the chart palette; `null` for the grouped remainder. */
  series: number | null;
  items?: T[];
}

/** Turns amounts (largest first) into at most `MAX_SLICES` + "Other" slices with their share of the total. */
export function toSlices(rows: { key: string; label: string; amount: string }[]): Slice<never>[] {
  const total = rows.reduce((sum, row) => sum.plus(row.amount), new Big(0));
  const pct = (amount: Big) => (total.lte(0) ? 0 : amount.div(total).times(100).round(1, Big.roundHalfUp).toNumber());
  const head = rows.slice(0, MAX_SLICES).map((row, series) => ({ ...row, percent: pct(new Big(row.amount)), series }));
  const tail = rows.slice(MAX_SLICES);
  if (tail.length === 0) return head;
  const other = tail.reduce((sum, row) => sum.plus(row.amount), new Big(0));
  return [...head, { key: 'other', label: 'Other', amount: other.toString(), percent: pct(other), series: null }];
}

/** A share that rounds to zero but is not zero reads "<0.1%", so a real expense never looks like nothing. */
export const shareText = ({ percent, amount }: Pick<Slice<never>, 'percent' | 'amount'>) =>
  percent === 0 && new Big(amount).gt(0) ? `<${formatPercent(0.1)}` : formatPercent(percent);
