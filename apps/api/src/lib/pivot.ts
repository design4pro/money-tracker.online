// Row rules follow MoneyMatter's pivot report (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';

import {
  ancestorIds,
  type CategoryNode,
  type PivotMeasure,
  type PivotRowDimension,
  type PivotRowDto,
  type ReportBucket,
} from '@mt/shared';

import { netBy } from './category-spending';
import type { CountedRow } from './stats';

/** A category, payee or tag that can head a row; only categories have a parent, only payees no colour. */
export interface PivotName {
  id: string;
  name: string;
  color?: string;
  parentId?: string | null;
  type?: CategoryNode['type'];
}

/** The row of what has no category, payee or tag. */
const RESIDUAL = {
  category: { id: 'uncategorized', label: 'Uncategorized' },
  subcategory: { id: 'uncategorized', label: 'Uncategorized' },
  payee: { id: 'no-payee', label: 'No payee' },
  tag: { id: 'no-tag', label: 'No tag' },
} satisfies Record<PivotRowDimension, { id: string; label: string }>;

type KeysOf = (row: CountedRow) => readonly (string | null)[];

/** The ids a row counts under. A transaction with several tags counts under each of them. */
const KEYS: Record<PivotRowDimension, KeysOf> = {
  category: (row) => [row.categoryId],
  subcategory: (row) => [row.categoryId],
  payee: (row) => [row.payeeId],
  tag: (row) => (row.tagIds.length > 0 ? row.tagIds : [null]),
};

const addTo = (amounts: Map<string | null, Big>, key: string | null, amount: Big.BigSource) =>
  amounts.set(key, (amounts.get(key) ?? new Big(0)).plus(amount));

/**
 * One column's figure per key: all income for income. For expenses, net spending is taken within each category and then
 * added up, so a refund reduces only its own category and categorised income such as a salary cancels no spending.
 */
function measureBy(rows: readonly CountedRow[], measure: PivotMeasure, keysOf: KeysOf): Map<string | null, Big> {
  const amounts = new Map<string | null, Big>();
  if (measure === 'income') {
    for (const row of rows) {
      if (row.type !== 'income') continue;
      for (const key of keysOf(row)) addTo(amounts, key, row.refAmount);
    }
    return amounts;
  }
  const byCategory = new Map<string | null, CountedRow[]>();
  for (const row of rows) {
    const categoryRows = byCategory.get(row.categoryId);
    if (categoryRows) categoryRows.push(row);
    else byCategory.set(row.categoryId, [row]);
  }
  for (const categoryRows of byCategory.values()) {
    for (const [key, amount] of netBy(categoryRows, keysOf)) addTo(amounts, key, amount);
  }
  return amounts;
}

const sum = (amounts: readonly Big[]) => amounts.reduce((total, amount) => total.plus(amount), new Big(0));

/** A row's figures, one per column. */
type Cells = Big[];

const addCells = (a: Cells, b: Cells): Cells => a.map((amount, i) => amount.plus(b[i]!));

interface Row {
  id: string;
  label: string;
  color: string | null;
  cells: Cells;
}

/** A top-level row and, under a parent category, the rows it is the sum of. */
interface Group extends Row {
  children: Row[];
}

const isEmpty = (row: Row) => row.cells.every((amount) => amount.eq(0));

const largestFirst = (a: Row, b: Row) => sum(b.cells).cmp(sum(a.cells)) || a.label.localeCompare(b.label);

/**
 * The rows and totals of a pivot table over the counted rows of a range. Rows with nothing in any column are left out.
 * Category rows are root categories and subcategory rows a parent per root with a child for each category below it;
 * net spending is clamped per assigned category before it is added up, so a column total of any dimension equals the
 * Expenses structure. Payee and tag rows are each netted per key, so their rows can add up to more than that total.
 */
export function pivotTable(
  counted: readonly CountedRow[],
  columns: readonly ReportBucket[],
  columnKeyOf: (time: Date) => string,
  dimension: PivotRowDimension,
  measure: PivotMeasure,
  names: readonly PivotName[],
) {
  const byColumn = new Map<string, CountedRow[]>(columns.map((column) => [column.key, []]));
  for (const row of counted) byColumn.get(columnKeyOf(row.time))!.push(row);
  const columnRows = columns.map((column) => byColumn.get(column.key)!);

  const cellsByKey = new Map<string | null, Cells>();
  columnRows.forEach((rows, i) => {
    for (const [key, amount] of measureBy(rows, measure, KEYS[dimension])) {
      const cells = cellsByKey.get(key) ?? columns.map(() => new Big(0));
      cells[i] = amount;
      cellsByKey.set(key, cells);
    }
  });

  const known = new Map(names.map((name) => [name.id, name]));
  const categories = names.map(({ id, parentId = null, type = 'custom' }) => ({ id, parentId, type }));
  const rootOf = (id: string) => ancestorIds(id, categories).at(-1) ?? id;
  const rowOf = (key: string | null, cells: Cells): Row => {
    const name = key === null ? undefined : known.get(key);
    const { id, label } = name ? { id: name.id, label: name.name } : RESIDUAL[dimension];
    return { id, label, color: name?.color ?? null, cells };
  };

  const isCategory = dimension === 'category' || dimension === 'subcategory';
  const groups = new Map<string, Group>();
  const direct = new Map<string, Cells>();
  for (const [key, cells] of cellsByKey) {
    const isChild = isCategory && key !== null && known.has(key) && rootOf(key) !== key;
    const top = rowOf(isChild ? rootOf(key) : key, cells);
    const group = groups.get(top.id);
    if (group) group.cells = addCells(group.cells, cells);
    else groups.set(top.id, { ...top, children: [] });
    if (dimension !== 'subcategory') continue;
    if (isChild) groups.get(top.id)!.children.push(rowOf(key, cells));
    else direct.set(top.id, cells);
  }

  const rows: PivotRowDto[] = [];
  const toDto = (row: Row, parentId: string | null, kind: PivotRowDto['kind']): PivotRowDto => ({
    id: row.id,
    label: row.label,
    color: row.color,
    parentId,
    kind,
    values: Object.fromEntries(columns.map((column, i) => [column.key, row.cells[i]!.toFixed()])),
    total: sum(row.cells).toFixed(),
  });
  const shown = [...groups.values()].filter((group) => !isEmpty(group)).sort(largestFirst);
  for (const group of shown) {
    const children = group.children.filter((child) => !isEmpty(child));
    const own = direct.get(group.id);
    if (children.length > 0 && own) {
      const row = { id: `${group.id}:direct`, label: '(direct)', color: group.color, cells: own };
      if (!isEmpty(row)) children.push(row);
    }
    rows.push(toDto(group, null, children.length > 0 ? 'parent' : 'flat'));
    for (const child of children.sort(largestFirst)) rows.push(toDto(child, group.id, 'child'));
  }

  // A transaction with several tags is in several rows, and a refund can sit under another payee than its purchase, so
  // tag and payee totals are measured over the transactions themselves, netted within each category.
  const totals = columnRows.map((countedRows, i) =>
    dimension === 'tag' || dimension === 'payee'
      ? (measureBy(countedRows, measure, () => ['all']).get('all') ?? new Big(0))
      : sum(shown.map((group) => group.cells[i]!)),
  );

  return {
    rows,
    columnTotals: Object.fromEntries(columns.map((column, i) => [column.key, totals[i]!.toFixed()])),
    grandTotal: sum(totals).toFixed(),
  };
}
