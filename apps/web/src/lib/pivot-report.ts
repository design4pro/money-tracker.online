import type { ReportSearch } from '~/lib/report-range';

import { descendantIds, PIVOT_MEASURES, PIVOT_ROW_DIMENSIONS } from '@mt/shared';
import type {
  CategoryNode,
  PivotMeasure,
  PivotRowDimension,
  PivotRowDto,
  ReportRange,
  TransactionFilters,
} from '@mt/shared';

/** The Reports URL: the report range of the Analytics page, plus what the rows are and what the cells sum. */
export interface PivotSearch extends ReportSearch {
  rows?: PivotRowDimension;
  measure?: PivotMeasure;
}

export interface PivotView {
  rows: PivotRowDimension;
  measure: PivotMeasure;
}

export const ROWS_LABELS: Record<PivotRowDimension, { many: string; one: string }> = {
  category: { many: 'Categories', one: 'Category' },
  subcategory: { many: 'Subcategories', one: 'Subcategory' },
  payee: { many: 'Payees', one: 'Payee' },
  tag: { many: 'Tags', one: 'Tag' },
};

export const MEASURE_LABELS: Record<PivotMeasure, string> = { expense: 'Expenses', income: 'Income' };

/** The URL's `rows` and `measure`; anything else is left out. */
export function parsePivotSearch(search: Record<string, unknown>): Pick<PivotSearch, 'rows' | 'measure'> {
  return {
    rows: PIVOT_ROW_DIMENSIONS.find((rows) => rows === search.rows),
    measure: PIVOT_MEASURES.find((measure) => measure === search.measure),
  };
}

export function pivotView({ rows = 'category', measure = 'expense' }: PivotSearch): PivotView {
  return { rows, measure };
}

/** The rows on screen: a parent's subcategories only while it is expanded. */
export function shownRows(rows: PivotRowDto[], expanded: ReadonlySet<string>): PivotRowDto[] {
  return rows.filter((row) => row.parentId === null || expanded.has(row.parentId));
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
  { rows, measure }: PivotView,
  { from, to }: ReportRange,
  categories: readonly CategoryNode[],
): TransactionFilters | null {
  if (RESIDUAL_IDS.has(row.id) || row.id.endsWith(':direct')) return null;
  if (row.kind === 'child' && descendantIds(row.id, categories).length > 0) return null;
  const key = rows === 'payee' ? 'payeeId' : rows === 'tag' ? 'tagId' : 'categoryId';
  return { [key]: row.id, type: measure, from, to, isPlanned: false };
}
