import { describe, expect, it } from 'vitest';
import { pivotCellFilters, shownRows } from '~/lib/pivot-report';

import type { PivotRowDto } from '@mt/shared';

const row = (id: string, kind: PivotRowDto['kind'] = 'flat', parentId: string | null = null): PivotRowDto => ({
  id,
  label: id,
  color: null,
  parentId,
  kind,
  values: {},
  total: '0',
});

/** Food > Dining > Pizza, and Home with no subcategory. */
const categories = [
  { id: 'food', parentId: null, type: 'custom' },
  { id: 'dining', parentId: 'food', type: 'custom' },
  { id: 'pizza', parentId: 'dining', type: 'custom' },
  { id: 'home', parentId: null, type: 'custom' },
] as const;

const march = { from: '2026-03-01', to: '2026-03-31' };
const shown = { ...march, type: 'expense', isPlanned: false };

describe('pivotCellFilters', () => {
  const filters = (
    target: PivotRowDto,
    rows: 'category' | 'subcategory' | 'payee' | 'tag',
    measure: 'expense' | 'income' = 'expense',
  ) => pivotCellFilters(target, { rows, measure }, march, categories);

  it('narrows the list to the row, the measure as its type, and the dates of the cell', () => {
    expect(filters(row('home'), 'category')).toEqual({ ...shown, categoryId: 'home' });
    expect(filters(row('acme'), 'payee')).toEqual({ ...shown, payeeId: 'acme' });
    expect(filters(row('trip'), 'tag', 'income')).toEqual({ ...shown, type: 'income', tagId: 'trip' });
  });

  it('links a parent category, and a subcategory with nothing below it', () => {
    expect(filters(row('food', 'parent'), 'subcategory')).toEqual({ ...shown, categoryId: 'food' });
    expect(filters(row('pizza', 'child', 'food'), 'subcategory')).toEqual({ ...shown, categoryId: 'pizza' });
  });

  // The list's category filter takes the subcategories too, and it has no filter for "none".
  it.each([
    ['what a parent has filed on itself', row('food:direct', 'child', 'food'), 'subcategory'],
    ['a subcategory with its own subcategory in another row', row('dining', 'child', 'food'), 'subcategory'],
    ['spending without a category', row('uncategorized'), 'category'],
    ['spending without a payee', row('no-payee'), 'payee'],
    ['spending without a tag', row('no-tag'), 'tag'],
  ] as const)('has no link for %s, which the list cannot show alone', (_, target, rows) => {
    expect(filters(target, rows)).toBeNull();
  });
});

describe('shownRows', () => {
  const rows = [row('food', 'parent'), row('pizza', 'child', 'food'), row('home')];

  it('hides the subcategories of a parent until it is expanded', () => {
    expect(shownRows(rows, new Set()).map((r) => r.id)).toEqual(['food', 'home']);
    expect(shownRows(rows, new Set(['food'])).map((r) => r.id)).toEqual(['food', 'pizza', 'home']);
  });
});
