import Big from 'big.js';
import type { ReportSearch } from '~/lib/report-range';

import { descendantIds, guardCell, PIVOT_MEASURES, PIVOT_ROW_DIMENSIONS, toCsv, wholePercentChange } from '@mt/shared';
import type {
  CategoryNode,
  PivotMeasure,
  PivotRowDimension,
  PivotRowDto,
  ReportRange,
  TransactionFilters,
} from '@mt/shared';

/**
 * The Reports URL: the report range of the Analytics page, plus what the rows are, what the cells sum, and how the
 * table shows them: sorted by a column (largest first unless `order` is "asc"), shaded, with the change per column.
 */
export interface PivotSearch extends ReportSearch {
  rows?: PivotRowDimension;
  measure?: PivotMeasure;
  sort?: string;
  order?: 'asc';
  heatmap?: true;
  change?: true;
}

export interface PivotView {
  rows: PivotRowDimension;
  measure: PivotMeasure;
  sort?: PivotSort;
  heatmap: boolean;
  change: boolean;
}

/** What the report is asked for; the rest of a view only changes how the table shows it. */
export type PivotShape = Pick<PivotView, 'rows' | 'measure'>;

export const ROWS_LABELS: Record<PivotRowDimension, { many: string; one: string }> = {
  category: { many: 'Categories', one: 'Category' },
  subcategory: { many: 'Subcategories', one: 'Subcategory' },
  payee: { many: 'Payees', one: 'Payee' },
  tag: { many: 'Tags', one: 'Tag' },
};

export const MEASURE_LABELS: Record<PivotMeasure, string> = { expense: 'Expenses', income: 'Income' };

/** The Reports tab's own URL params, next to those of the report range. */
export type PivotParams = Omit<PivotSearch, keyof ReportSearch>;

/** The URL's params of the Reports tab; a value it does not know is left out. */
export function parsePivotSearch(search: Record<string, unknown>): PivotParams {
  // A year's column key reaches here as a number.
  const sort = typeof search.sort === 'string' || typeof search.sort === 'number' ? String(search.sort) : undefined;
  return {
    rows: PIVOT_ROW_DIMENSIONS.find((rows) => rows === search.rows),
    measure: PIVOT_MEASURES.find((measure) => measure === search.measure),
    sort,
    order: search.order === 'asc' ? 'asc' : undefined,
    heatmap: search.heatmap === true ? true : undefined,
    change: search.change === true ? true : undefined,
  };
}

export function pivotView({
  rows = 'category',
  measure = 'expense',
  sort,
  order,
  heatmap,
  change,
}: PivotParams): PivotView {
  return {
    rows,
    measure,
    sort: sort ? { column: sort, order: order ?? 'desc' } : undefined,
    heatmap: heatmap ?? false,
    change: change ?? false,
  };
}

/** The rows on screen: a parent's subcategories only while it is expanded. */
export function shownRows(rows: PivotRowDto[], expanded: ReadonlySet<string>): PivotRowDto[] {
  return rows.filter((row) => row.parentId === null || expanded.has(row.parentId));
}

/** The sort column that stands for each row's total. Every other column is a period's key. */
export const TOTAL_COLUMN = 'total';

export interface PivotSort {
  column: string;
  order: 'asc' | 'desc';
}

/** What a click on a column's heading sorts by next: largest first, then smallest first, then the report's order. */
export function nextSort(sort: PivotSort | undefined, column: string): PivotSort | undefined {
  if (sort?.column !== column) return { column, order: 'desc' };
  return sort.order === 'desc' ? { column, order: 'asc' } : undefined;
}

/** A row's figure in a column; undefined when the report has no such column. */
export const figureIn = (row: PivotRowDto, column: string): string | undefined =>
  column === TOTAL_COLUMN ? row.total : row.values[column];

/**
 * The rows ordered by a column, subcategories among themselves and still after their parent. With no sort, or one by a
 * column the report does not have (the URL outlives a change of range), the order is the report's.
 */
export function sortRows(rows: PivotRowDto[], sort: PivotSort | undefined): PivotRowDto[] {
  if (!sort || rows.some((row) => figureIn(row, sort.column) === undefined)) return rows;
  const direction = sort.order === 'asc' ? 1 : -1;
  const sorted = (group: PivotRowDto[]) =>
    group.toSorted((a, b) => direction * new Big(figureIn(a, sort.column)!).cmp(figureIn(b, sort.column)!));
  return sorted(rows.filter((row) => row.parentId === null)).flatMap((parent) => [
    parent,
    ...sorted(rows.filter((row) => row.parentId === parent.id)),
  ]);
}

/** A heatmap step, `chart-seq-1` (lowest) to `chart-seq-5`; 0 is no shading. */
export type HeatLevel = 0 | 1 | 2 | 3 | 4 | 5;

/**
 * The heatmap of one column: a figure's step by its size against the largest of the column's top-level rows, in fifths.
 * Subcategories are left out of that largest figure, so they are read on the same scale as their parents.
 */
export function heatScale(rows: PivotRowDto[], column: string): (amount: string) => HeatLevel {
  const largest = rows
    .filter((row) => row.parentId === null)
    .map((row) => new Big(figureIn(row, column) ?? 0).abs())
    .reduce((max, size) => (size.gt(max) ? size : max), new Big(0));
  return (amount) => {
    const size = new Big(amount).abs();
    if (size.eq(0) || largest.eq(0)) return 0;
    const fifths = size.times(5).div(largest).round(0, Big.roundUp).toNumber();
    return Math.min(Math.max(fifths, 1), 5) as HeatLevel;
  };
}

/** What stands in for a change that has nothing to compare with. */
export const NO_PREVIOUS_DATA = 'no previous data';

/**
 * The change of a column's figure against the column before it, in whole percent. Null, shown as "no previous data",
 * for the first column and after a figure of 0.
 */
export function columnChange(values: Record<string, string>, keys: string[], index: number): number | null {
  const previous = values[keys[index - 1] ?? ''];
  if (previous === undefined) return null;
  return wholePercentChange(new Big(values[keys[index]!]!), new Big(previous));
}

/**
 * The table as CSV: its first column's heading, its columns, the rows given (the ones on screen, in their order) and
 * the totals. Amounts are the report's decimal strings; row names are guarded against being read as formulas. With
 * `change`, each period column is followed by its change in percent.
 */
export function pivotCsv({
  heading,
  columns,
  rows,
  columnTotals,
  grandTotal,
  change,
}: {
  heading: string;
  columns: { key: string; label: string }[];
  rows: PivotRowDto[];
  columnTotals: Record<string, string>;
  grandTotal: string;
  change: boolean;
}): string {
  const keys = columns.map((column) => column.key);
  const line = (name: string, values: Record<string, string>, total: string) => [
    name,
    ...keys.flatMap((key, index) =>
      change ? [values[key]!, String(columnChange(values, keys, index) ?? NO_PREVIOUS_DATA)] : [values[key]!],
    ),
    total,
  ];
  const labels = columns.flatMap(({ label }) => (change ? [label, `${label} change %`] : [label]));
  return toCsv([
    [heading, ...labels, 'Total'],
    ...rows.map((row) => line(guardCell(row.label), row.values, row.total)),
    line('Total', columnTotals, grandTotal),
  ]);
}

/** The rows of what has no category, payee or tag. */
const RESIDUAL_IDS = new Set(['uncategorized', 'no-payee', 'no-tag']);

/**
 * The transaction list filters for a cell: its row, the measure as the type, its dates, and no planned transactions,
 * which no report counts. Null when the list cannot show the row's transactions alone: it has no filter for "none",
 * and its category filter always takes the subcategories, so neither a parent's "(direct)" row nor a subcategory whose
 * own subcategories have other rows can be asked for.
 */
export function pivotCellFilters(
  row: Pick<PivotRowDto, 'id' | 'kind'>,
  { rows, measure }: PivotShape,
  { from, to }: ReportRange,
  categories: readonly CategoryNode[],
): TransactionFilters | null {
  if (RESIDUAL_IDS.has(row.id) || row.id.endsWith(':direct')) return null;
  if (row.kind === 'child' && descendantIds(row.id, categories).length > 0) return null;
  const key = rows === 'payee' ? 'payeeId' : rows === 'tag' ? 'tagId' : 'categoryId';
  return { [key]: row.id, type: measure, from, to, isPlanned: false };
}
