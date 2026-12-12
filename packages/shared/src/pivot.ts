import { z } from 'zod';

import {
  accountIdsParam,
  reportRangeQuery,
  type ReportBucket,
  type ReportGranularity,
  type ReportRange,
} from './report-range';
import { NO_ID, type TransactionFilters } from './transaction-filters';

export const PIVOT_ROW_DIMENSIONS = ['category', 'subcategory', 'payee', 'tag'] as const;
export type PivotRowDimension = (typeof PIVOT_ROW_DIMENSIONS)[number];

export const PIVOT_MEASURES = ['expense', 'income'] as const;
export type PivotMeasure = (typeof PIVOT_MEASURES)[number];

/** The report then applies `PIVOT_CAP` to the range. */
export const pivotQuery = reportRangeQuery.safeExtend({
  rows: z.enum(PIVOT_ROW_DIMENSIONS),
  measure: z.enum(PIVOT_MEASURES),
  accountIds: accountIdsParam,
});

export interface PivotRowDto {
  /**
   * A category, payee or tag id; `uncategorized`, `no-payee` or `no-tag` for what has none; `<categoryId>:direct` for
   * what is filed on a parent category itself.
   */
  id: string;
  label: string;
  /** Null for payees and for the rows of what has no category or tag. */
  color: string | null;
  parentId: string | null;
  /** A `parent` is followed by its `child` rows and is their sum. */
  kind: 'flat' | 'parent' | 'child';
  /** A decimal string in the base currency for every column key. */
  values: Record<string, string>;
  total: string;
}

/** GET /api/analytics/pivot */
export interface PivotDto {
  currencyCode: string | null;
  columns: ReportBucket[];
  rows: PivotRowDto[];
  /**
   * The sum of the `flat` and `parent` rows; for payee and tag rows, the measure over every transaction counted once,
   * netted within each category.
   */
  columnTotals: Record<string, string>;
  grandTotal: string;
}

/** The row of what has no category, payee or tag. */
export const PIVOT_RESIDUALS = {
  category: { id: 'uncategorized', label: 'Uncategorized' },
  subcategory: { id: 'uncategorized', label: 'Uncategorized' },
  payee: { id: 'no-payee', label: 'No payee' },
  tag: { id: 'no-tag', label: 'No tag' },
} satisfies Record<PivotRowDimension, { id: string; label: string }>;

const DIRECT_SUFFIX = ':direct';

/** The id of the row of what is filed on a parent category itself. */
export const directRowId = (categoryId: string) => `${categoryId}${DIRECT_SUFFIX}`;

/**
 * The transaction list filters behind a figure of the pivot: the measure, the dates of the figure and, except in the
 * totals row (`row` null), what the row counts. A figure that spans several columns takes `netPeriod`, the columns'
 * granularity, so that refunds are netted within each column as the report does.
 */
export function pivotCellFilters(
  row: Pick<PivotRowDto, 'id' | 'kind'> | null,
  { rows, measure }: { rows: PivotRowDimension; measure: PivotMeasure },
  { from, to }: ReportRange,
  netPeriod?: ReportGranularity,
): TransactionFilters {
  const filters: TransactionFilters = { measure, from, to, ...(netPeriod && { netPeriod }) };
  if (!row) return filters;
  const key = rows === 'payee' ? 'payeeId' : rows === 'tag' ? 'tagId' : 'categoryId';
  if (row.id === PIVOT_RESIDUALS[rows].id) return { ...filters, [key]: NO_ID };
  // A subcategory's row, and "(direct)", hold what is filed on that category itself.
  const direct = row.id.endsWith(DIRECT_SUFFIX);
  const id = direct ? row.id.slice(0, -DIRECT_SUFFIX.length) : row.id;
  return { ...filters, [key]: id, ...((direct || row.kind === 'child') && { categoryOnly: true }) };
}
