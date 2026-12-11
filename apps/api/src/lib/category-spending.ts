import Big from 'big.js';

import { ancestorIds, type CategoryNode } from '@mt/shared';

import type { CountedRow } from './stats';

/** `YYYY-MM` of the time, in UTC like the month boundaries. */
const monthOf = (time: Date) => time.toISOString().slice(0, 7);

/**
 * Net spending per category over the rows of a month or a report range: expenses minus income that carries a category, never below
 * 0. Income without a category (a salary) is not a refund and is skipped. Both the Analytics overview and the
 * category widgets read their figures from here, so they agree.
 */
export function netByCategory(rows: readonly CountedRow[]): Map<string | null, Big> {
  return netBy(rows, (row) => [row.categoryId]);
}

/** The same rule, netted per key; a row counts under every key `keysOf` gives it. */
export function netBy(
  rows: readonly CountedRow[],
  keysOf: (row: CountedRow) => readonly (string | null)[],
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

/** `netByCategory` for each of `months` (an entry for every month, in order); rows outside them are ignored. */
export function monthlyNet(
  rows: readonly CountedRow[],
  months: readonly string[],
): Map<string, Map<string | null, Big>> {
  const byMonth = new Map<string, CountedRow[]>(months.map((month) => [month, []]));
  for (const row of rows) byMonth.get(monthOf(row.time))?.push(row);
  return new Map(months.map((month) => [month, netByCategory(byMonth.get(month)!)]));
}

/**
 * Adds each category's net into a target category: its root, or with `chosen` the nearest chosen category on the
 * way up from the category itself (a chosen child keeps its own spending, the chosen parent gets the rest). Spending
 * without a category, and under no chosen category, is dropped. Every chosen category has an entry, in its order.
 */
export function rollUp(
  net: ReadonlyMap<string | null, Big>,
  categories: readonly CategoryNode[],
  chosen?: readonly string[],
): Map<string, Big> {
  const result = new Map<string, Big>((chosen ?? []).map((id) => [id, new Big(0)]));
  for (const [categoryId, amount] of net) {
    if (categoryId === null) continue;
    const path = [categoryId, ...ancestorIds(categoryId, categories)];
    const target = chosen ? path.find((id) => result.has(id)) : path[path.length - 1];
    if (target === undefined) continue;
    result.set(target, (result.get(target) ?? new Big(0)).plus(amount));
  }
  return result;
}

/** The `count` root categories with the most rolled-up spending over all months, largest first, ties by name. */
export function topRoots(
  netByMonth: ReadonlyMap<string, ReadonlyMap<string | null, Big>>,
  categories: readonly (CategoryNode & { name: string })[],
  count: number,
): string[] {
  const total = new Map<string, Big>();
  for (const net of netByMonth.values()) {
    for (const [root, amount] of rollUp(net, categories)) total.set(root, (total.get(root) ?? new Big(0)).plus(amount));
  }
  const name = new Map(categories.map((category) => [category.id, category.name]));
  return [...total]
    .filter(([, amount]) => amount.gt(0))
    .sort((a, b) => b[1].cmp(a[1]) || (name.get(a[0]) ?? a[0]).localeCompare(name.get(b[0]) ?? b[0]))
    .slice(0, count)
    .map(([id]) => id);
}
