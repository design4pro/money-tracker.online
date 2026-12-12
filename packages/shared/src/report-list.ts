import Big from 'big.js';

import type { ListSummary } from './list-summary';
import type { PivotMeasure } from './pivot';
import { reportBuckets, type ReportGranularity } from './report-range';

/** What a listed transaction adds to a report figure: one amount the report files under one category on one day. */
export interface ReportPart {
  /** `YYYY-MM-DD` (UTC) of the transaction; for what a linked refund takes off, the refund's day. */
  day: string;
  type: 'income' | 'expense';
  categoryId: string | null;
  /** In the base currency; negative for what a linked refund takes off. */
  refAmount: string;
}

type Netted = Pick<ReportPart, 'type' | 'categoryId' | 'refAmount'>;

/**
 * Net spending per key: expenses minus income that carries a category, never below 0. Income without a category (a
 * salary) is not a refund and is skipped. A row counts under every key `keysOf` gives it.
 */
export function netBy<Row extends Netted>(
  rows: readonly Row[],
  keysOf: (row: Row) => readonly (string | null)[],
): Map<string | null, Big> {
  const net = new Map<string | null, Big>();
  for (const row of rows) {
    if (row.type === 'income' && row.categoryId === null) continue;
    const amount = new Big(row.refAmount);
    const signed = row.type === 'expense' ? amount : amount.times(-1);
    for (const key of keysOf(row)) net.set(key, (net.get(key) ?? new Big(0)).plus(signed));
  }
  for (const [key, amount] of net) if (amount.lt(0)) net.set(key, new Big(0));
  return net;
}

const sum = (amounts: Iterable<Big.BigSource>) =>
  [...amounts].reduce<Big>((total, amount) => total.plus(amount), new Big(0));

/**
 * The summary of a list under a report figure: of the whole list on the server, of its ticked rows in the browser.
 * Its total under `measure` is the report's figure. Spending is netted within each category and `netPeriod`, never
 * below 0, and then added up.
 */
export function reportSummary(
  parts: readonly (ReportPart & { transactionId: string })[],
  measure: PivotMeasure,
  netPeriod?: ReportGranularity,
): ListSummary {
  const periods = new Map<string, ReportPart[]>();
  for (const part of parts) {
    const key = netPeriod ? reportBuckets({ from: part.day, to: part.day }, netPeriod)[0]!.key : '';
    const period = periods.get(key);
    if (period) period.push(part);
    else periods.set(key, [part]);
  }
  const total =
    measure === 'income'
      ? sum(parts.map((part) => part.refAmount))
      : sum([...periods.values()].map((period) => sum(netBy(period, (part) => [part.categoryId]).values())));
  const income = measure === 'income' ? total : new Big(0);
  const expense = measure === 'expense' ? total : new Big(0);
  return {
    count: new Set(parts.map((part) => part.transactionId)).size,
    income: income.toFixed(),
    expense: expense.toFixed(),
    net: income.minus(expense).toFixed(),
    transfers: '0',
  };
}
