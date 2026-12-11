import { z } from 'zod';

import { accountIdsParam, reportRangeQuery, type ReportBucket } from './report-range';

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
