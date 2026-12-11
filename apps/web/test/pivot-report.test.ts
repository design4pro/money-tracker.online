import { describe, expect, it } from 'vitest';
import {
  pivotCellFilters,
  columnChange,
  heatScale,
  nextSort,
  parsePivotSearch,
  pivotCsv,
  pivotView,
  shownRows,
  sortRows,
} from '~/lib/pivot-report';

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

describe('sortRows', () => {
  const figures = (id: string, january: string, total: string, kind?: PivotRowDto['kind'], parentId?: string) => ({
    ...row(id, kind, parentId ?? null),
    values: { '2026-01': january },
    total,
  });
  // As the API sends them: a parent, its subcategories after it, then the others.
  const rows = [
    figures('food', '9', '100', 'parent'),
    figures('dining', '1', '70', 'child', 'food'),
    figures('food:direct', '8', '30', 'child', 'food'),
    figures('home', '10.5', '60'),
    figures('car', '2', '200'),
  ];
  const ids = (column: string, order: 'asc' | 'desc') => sortRows(rows, { column, order }).map((r) => r.id);

  it('sorts by a column, both ways, comparing the decimals as numbers', () => {
    expect(ids('2026-01', 'desc')).toEqual(['home', 'food', 'food:direct', 'dining', 'car']);
    expect(ids('2026-01', 'asc')).toEqual(['car', 'food', 'dining', 'food:direct', 'home']);
  });

  it('sorts by the total, both ways, with subcategories staying under their parent', () => {
    expect(ids('total', 'desc')).toEqual(['car', 'food', 'dining', 'food:direct', 'home']);
    expect(ids('total', 'asc')).toEqual(['home', 'food', 'food:direct', 'dining', 'car']);
  });

  it('keeps the order of the report with no sort, or with a column the report does not have', () => {
    expect(sortRows(rows, undefined)).toEqual(rows);
    expect(sortRows(rows, { column: '2019-05', order: 'asc' })).toEqual(rows);
  });
});

describe('heatScale', () => {
  const figures = (id: string, january: string, total: string, kind?: PivotRowDto['kind'], parentId?: string) => ({
    ...row(id, kind, parentId ?? null),
    values: { '2026-01': january },
    total,
  });
  const rows = [
    figures('food', '100', '1000', 'parent'),
    figures('dining', '60', '400', 'child', 'food'),
    figures('home', '20', '200'),
  ];

  it('puts a cell in one of five steps by its share of the largest figure in its column', () => {
    const level = heatScale(rows, '2026-01');
    expect(['0.01', '20', '20.01', '40', '60', '80', '80.01', '100'].map(level)).toEqual([1, 1, 2, 2, 3, 4, 5, 5]);
  });

  it('measures the total column against the largest total', () => {
    expect(heatScale(rows, 'total')('200')).toBe(1);
    expect(heatScale(rows, 'total')('1000')).toBe(5);
  });

  it('goes by size for a figure below zero', () => {
    expect(heatScale([figures('a', '-100', '0'), figures('b', '50', '0')], '2026-01')('-100')).toBe(5);
  });

  it('leaves zero, and a column of zeros, unshaded', () => {
    expect(heatScale(rows, '2026-01')('0.00')).toBe(0);
    expect(heatScale([figures('a', '0', '0')], '2026-01')('0')).toBe(0);
  });
});

describe('columnChange', () => {
  const keys = ['2026-01', '2026-02', '2026-03', '2026-04'];
  const values = { '2026-01': '80', '2026-02': '100', '2026-03': '0', '2026-04': '30' };

  it('is the change against the column before, in whole percent', () => {
    expect(columnChange(values, keys, 1)).toBe(25);
    expect(columnChange(values, keys, 2)).toBe(-100);
    expect(columnChange({ '2026-01': '3', '2026-02': '2' }, keys, 1)).toBe(-33);
  });

  it('measures against the size of a figure below zero', () => {
    expect(columnChange({ '2026-01': '-50', '2026-02': '50' }, keys, 1)).toBe(200);
  });

  it('is none after a column of zero, and for the first column', () => {
    expect(columnChange(values, keys, 3)).toBeNull();
    expect(columnChange(values, keys, 0)).toBeNull();
  });
});

describe('pivotCsv', () => {
  const figures = (label: string, january: string, february: string, total: string): PivotRowDto => ({
    ...row(label),
    values: { '2026-01': january, '2026-02': february },
    total,
  });
  const table = {
    heading: 'Payee',
    columns: [
      { key: '2026-01', label: 'January 2026' },
      { key: '2026-02', label: 'February 2026' },
    ],
    rows: [figures('Acme, Inc.', '80', '100', '180'), figures('"Bob"', '0', '-5.5', '-5.5')],
    columnTotals: { '2026-01': '80', '2026-02': '94.5' },
    grandTotal: '174.5',
    change: false,
  };

  it('has the rows in their order, every column and the totals, with the amounts as the report sends them', () => {
    expect(pivotCsv(table)).toBe(
      'Payee,January 2026,February 2026,Total\r\n' +
        '"Acme, Inc.",80,100,180\r\n' +
        '"""Bob""",0,-5.5,-5.5\r\n' +
        'Total,80,94.5,174.5\r\n',
    );
  });

  it('puts the change beside each column while the table shows it', () => {
    expect(pivotCsv({ ...table, change: true })).toBe(
      'Payee,January 2026,January 2026 change %,February 2026,February 2026 change %,Total\r\n' +
        '"Acme, Inc.",80,no previous data,100,25,180\r\n' +
        '"""Bob""",0,no previous data,-5.5,no previous data,-5.5\r\n' +
        'Total,80,no previous data,94.5,18,174.5\r\n',
    );
  });

  it('keeps a spreadsheet from reading a name as a formula, and leaves negative amounts as numbers', () => {
    const names = ['=1+1', '+48 600', '-cmd', '@SUM(A1)', '\tTab'];
    const csv = pivotCsv({ ...table, rows: names.map((name) => figures(name, '-1', '0', '-1')) });
    expect(csv.split('\r\n').slice(1, -2)).toEqual([
      "'=1+1,-1,0,-1",
      "'+48 600,-1,0,-1",
      "'-cmd,-1,0,-1",
      "'@SUM(A1),-1,0,-1",
      "'\tTab,-1,0,-1",
    ]);
  });
});

describe('the view in the URL', () => {
  it('reads the sort, the heatmap and the change', () => {
    expect(pivotView(parsePivotSearch({ sort: 'total', order: 'asc', heatmap: true, change: true }))).toEqual({
      rows: 'category',
      measure: 'expense',
      sort: { column: 'total', order: 'asc' },
      heatmap: true,
      change: true,
    });
  });

  it('has none of them unless asked, and sorts largest first unless the order is ascending', () => {
    expect(pivotView(parsePivotSearch({ heatmap: 'yes', change: false, order: 'asc' }))).toEqual({
      rows: 'category',
      measure: 'expense',
      sort: undefined,
      heatmap: false,
      change: false,
    });
    expect(pivotView(parsePivotSearch({ sort: '2026-01', order: 'up' })).sort).toEqual({
      column: '2026-01',
      order: 'desc',
    });
  });

  it('takes a year as a column, which the URL reads as a number', () => {
    expect(parsePivotSearch({ sort: 2026 }).sort).toBe('2026');
  });

  it('goes from largest first to smallest first to the report order as a column is clicked', () => {
    const largest = { column: 'total', order: 'desc' } as const;
    expect(nextSort(undefined, 'total')).toEqual(largest);
    expect(nextSort(largest, 'total')).toEqual({ column: 'total', order: 'asc' });
    expect(nextSort({ column: 'total', order: 'asc' }, 'total')).toBeUndefined();
    expect(nextSort(largest, '2026-01')).toEqual({ column: '2026-01', order: 'desc' });
  });
});
