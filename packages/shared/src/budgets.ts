import { ancestorIds, type CategoryNode } from './category-tree';

/** `YYYY-MM` with a real month. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Start (inclusive) and end (exclusive) of a month as UTC instants. */
export function monthBounds(month: string): { start: Date; end: Date } {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return { start: new Date(Date.UTC(year, mon - 1, 1)), end: new Date(Date.UTC(year, mon, 1)) };
}

/** The `count` months ending at `month`, oldest first. */
export function monthsEndingAt(month: string, count: number): string[] {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const index = year * 12 + (mon - 1) - (count - 1 - i);
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

/**
 * The line that counts a category's spending: the nearest line on the way up the tree, starting at the category
 * itself. A line claiming a subcategory therefore takes it away from the line of its parent.
 */
export function lineForCategory(
  categoryId: string | null,
  nodes: readonly CategoryNode[],
  lineByCategory: ReadonlyMap<string, string>,
): string | null {
  if (!categoryId) return null;
  for (const id of [categoryId, ...ancestorIds(categoryId, nodes)]) {
    const line = lineByCategory.get(id);
    if (line) return line;
  }
  return null;
}

export type BudgetCarryMode = 'none' | 'floor' | 'signed';

/** The months from `from` up to and including `to`, oldest first; empty when `from` is after `to`. */
export function monthsFromTo(from: string, to: string): string[] {
  const result: string[] = [];
  for (let m = from; m <= to; m = nextMonth(m)) result.push(m);
  return result;
}

function nextMonth(month: string): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, mon, 1)).toISOString().slice(0, 7);
}
