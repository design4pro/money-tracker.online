import { z } from 'zod';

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

export const BUDGET_CARRY_MODES = ['none', 'floor', 'signed'] as const;
export type BudgetCarryMode = (typeof BUDGET_CARRY_MODES)[number];

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
export const MAX_LINE_CATEGORIES = 50;
/** The longest budget note, in characters. */
export const BUDGET_NOTE_MAX = 1000;

const name = z.string().trim().min(1).max(200);
const lineFields = {
  name,
  categoryIds: z.array(z.string().min(1)).max(MAX_LINE_CATEGORIES),
  carry: z.enum(BUDGET_CARRY_MODES),
  /** `null` takes the line out of its group. */
  groupId: z.string().min(1).nullable(),
};
export const budgetLineBody = z.object({
  ...lineFields,
  categoryIds: lineFields.categoryIds.default([]),
  carry: lineFields.carry.default('none'),
  groupId: lineFields.groupId.optional(),
});
// No defaults here: a field left out of an update must stay as it is.
export const budgetLinePatchBody = z
  .object(lineFields)
  .partial()
  .refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' });
export const budgetGroupBody = z.object({ name });
/** A note, trimmed; `null` or blank deletes it. */
export const budgetNoteBody = z.object({
  note: z
    .string()
    .trim()
    .max(BUDGET_NOTE_MAX)
    .nullable()
    .transform((note) => (note ? note : null)),
});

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
