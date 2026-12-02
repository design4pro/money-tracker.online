import { ancestorIds, type CategoryNode } from './category-tree';

/** `YYYY-MM` with a real month. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Start (inclusive) and end (exclusive) of a month as UTC instants. */
export function monthBounds(month: string): { start: Date; end: Date } {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return { start: new Date(Date.UTC(year, mon - 1, 1)), end: new Date(Date.UTC(year, mon, 1)) };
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
