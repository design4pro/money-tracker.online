import { describe, expect, it } from 'vitest';

import { pivotCellFilters, transactionQuery } from '../src';

const march = { from: '2026-03-01', to: '2026-03-31' };

describe('pivotCellFilters', () => {
  const filters = (id: string, rows: 'category' | 'subcategory' | 'payee' | 'tag', kind = 'flat' as const) =>
    pivotCellFilters({ id, kind }, { rows, measure: 'expense' }, march);
  const shown = { measure: 'expense', ...march };

  it('narrows the list to the measure, the dates and the row', () => {
    expect(filters('home', 'category')).toEqual({ ...shown, categoryId: 'home' });
    expect(filters('acme', 'payee')).toEqual({ ...shown, payeeId: 'acme' });
    expect(filters('trip', 'tag')).toEqual({ ...shown, tagId: 'trip' });
  });

  it('asks for "none" in the rows of what has no category, payee or tag', () => {
    expect(filters('uncategorized', 'category')).toEqual({ ...shown, categoryId: 'none' });
    expect(filters('no-payee', 'payee')).toEqual({ ...shown, payeeId: 'none' });
    expect(filters('no-tag', 'tag')).toEqual({ ...shown, tagId: 'none' });
  });

  it('takes a subcategory row and "(direct)" without subcategories, and a parent with them', () => {
    const child = pivotCellFilters({ id: 'dining', kind: 'child' }, { rows: 'subcategory', measure: 'expense' }, march);
    expect(child).toEqual({ ...shown, categoryId: 'dining', categoryOnly: true });
    const direct = pivotCellFilters(
      { id: 'food:direct', kind: 'child' },
      { rows: 'subcategory', measure: 'expense' },
      march,
    );
    expect(direct).toEqual({ ...shown, categoryId: 'food', categoryOnly: true });
    const parent = pivotCellFilters({ id: 'food', kind: 'parent' }, { rows: 'subcategory', measure: 'income' }, march);
    expect(parent).toEqual({ ...march, measure: 'income', categoryId: 'food' });
  });

  it('leaves the row out for the totals row, and takes the period refunds are netted by', () => {
    expect(pivotCellFilters(null, { rows: 'tag', measure: 'expense' }, march, 'month')).toEqual({
      ...shown,
      netPeriod: 'month',
    });
  });

  it('reaches the API query string', () => {
    const query = transactionQuery(
      { measure: 'expense', netPeriod: 'month', categoryId: 'food', categoryOnly: true, counted: true },
      { limit: 1 },
    );
    expect(query.toString()).toBe(
      'limit=1&categoryId=food&categoryOnly=true&counted=true&measure=expense&netPeriod=month',
    );
  });
});
