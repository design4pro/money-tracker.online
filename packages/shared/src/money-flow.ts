// The money flow builder follows MoneyMatter's (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';
import { z } from 'zod';

import { percentOf } from './budget-pace';
import { ancestorIds, type CategoryNode } from './category-tree';
import { accountIdsParam, MONEY_FLOW_CAP, reportRangeProblem } from './report-range';

export const moneyFlowQuery = z
  .object({ from: z.iso.date(), to: z.iso.date(), accountIds: accountIdsParam })
  .refine((query) => query.from <= query.to, { message: 'from must not be after to', path: ['from'] })
  .refine((query) => !reportRangeProblem(query, 'year', MONEY_FLOW_CAP), {
    message: `the range must not cover more than ${MONEY_FLOW_CAP.maxBuckets} calendar years`,
    path: ['to'],
  });

/** A counted transaction, or one split of it; `refAmount` is in the base currency. */
export interface MoneyFlowRow {
  categoryId: string | null;
  type: 'income' | 'expense';
  refAmount: string;
}

export type MoneyFlowNodeKind = 'source' | 'hub' | 'expense' | 'saved' | 'deficit' | 'other';

export interface MoneyFlowNodeDto {
  id: string;
  kind: MoneyFlowNodeKind;
  /** The root category of a source or expense node; null on every other node and for rows without a category. */
  categoryId: string | null;
  label: string;
  amount: string;
  /** `amount` as a percentage of `income`, to one decimal; null when there is no income. */
  shareOfIncome: number | null;
  /** On an `other` node only: the categories folded into it, largest first. */
  folded?: MoneyFlowFoldedDto[];
}

/** A category inside an Other node; `categoryId` is null for rows without a category. */
export type MoneyFlowFoldedDto = Pick<MoneyFlowNodeDto, 'categoryId' | 'label' | 'amount' | 'shareOfIncome'>;

export interface MoneyFlowLinkDto {
  source: string;
  target: string;
  amount: string;
}

export interface MoneyFlowFigures {
  /** The sum of the sources and of the expense nodes. Refunds are netted off both: linked ones as in cash flow, unlinked categorised ones per category. */
  income: string;
  expense: string;
  saved: string;
  deficit: string;
  nodes: MoneyFlowNodeDto[];
  links: MoneyFlowLinkDto[];
}

/** GET /api/analytics/money-flow */
export interface MoneyFlowDto extends MoneyFlowFigures {
  from: string;
  to: string;
  currencyCode: string | null;
}

type Side = 'source' | 'expense';

interface Entry {
  id: string;
  kind: MoneyFlowNodeKind;
  categoryId: string | null;
  label: string;
  value: Big;
  folded?: Entry[];
}

const HUB_ID = 'hub';
const MAX_NODES_PER_SIDE = 8;
const UNCATEGORIZED: Record<Side, string> = { source: 'Uncategorized income', expense: 'Uncategorized' };

const total = (entries: readonly Entry[]) => entries.reduce((sum, entry) => sum.plus(entry.value), new Big(0));

const add = <K>(sums: Map<K, Big>, key: K, amount: Big) => sums.set(key, (sums.get(key) ?? new Big(0)).plus(amount));

/**
 * What each root category brought in and what it spent. Each assigned category nets its expenses against its income
 * (a refund), as the Expenses structure does, and counts on the side the result falls on. Income and expenses without
 * a category are not netted.
 */
function netSides(rows: readonly MoneyFlowRow[], categories: readonly CategoryNode[]) {
  const sides: Record<Side, Map<string | null, Big>> = { source: new Map(), expense: new Map() };
  const net = new Map<string, Big>();
  for (const row of rows) {
    const amount = new Big(row.refAmount);
    if (row.categoryId === null) add(sides[row.type === 'income' ? 'source' : 'expense'], null, amount);
    else add(net, row.categoryId, row.type === 'expense' ? amount : amount.times(-1));
  }
  for (const [categoryId, amount] of net) {
    const root = ancestorIds(categoryId, categories).at(-1) ?? categoryId;
    if (amount.gt(0)) add(sides.expense, root, amount);
    if (amount.lt(0)) add(sides.source, root, amount.abs());
  }
  return sides;
}

/**
 * The largest nodes of a side, up to 8 that each hold at least 1 % of it, then the rest as one Other node. A single
 * leftover stays as it is. `entries` are largest first.
 */
function fold(side: Side, entries: Entry[]): Entry[] {
  const sideTotal = total(entries);
  const kept = entries.slice(0, MAX_NODES_PER_SIDE).filter((entry) => entry.value.times(100).gte(sideTotal));
  if (entries.length - kept.length <= 1) return entries;
  const folded = entries.slice(kept.length);
  return [
    ...kept,
    { id: `${side}:other`, kind: 'other', categoryId: null, label: 'Other', value: total(folded), folded },
  ];
}

/**
 * Where the income of the rows went: from income sources through root spending categories to what was saved, or from
 * savings when spending was larger. `saved` minus `deficit` is the rows' gross income minus their gross expenses.
 */
export function buildMoneyFlow(
  rows: readonly MoneyFlowRow[],
  categories: readonly (CategoryNode & { name: string })[],
): MoneyFlowFigures {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const sides = netSides(rows, categories);
  const entries = (side: Side): Entry[] =>
    [...sides[side]]
      .filter(([, value]) => value.gt(0))
      .map(([categoryId, value]) => ({
        id: `${side}:${categoryId ?? 'uncategorized'}`,
        kind: side,
        categoryId,
        label: categoryId === null ? UNCATEGORIZED[side] : (names.get(categoryId) ?? categoryId),
        value,
      }))
      .sort((a, b) => b.value.cmp(a.value) || a.label.localeCompare(b.label));

  const sources = entries('source');
  const expenses = entries('expense');
  const income = total(sources);
  const expense = total(expenses);
  const net = income.minus(expense);
  const saved = net.gt(0) ? net : new Big(0);
  const deficit = net.lt(0) ? net.abs() : new Big(0);

  const inflows = fold('source', sources);
  if (deficit.gt(0)) {
    inflows.push({ id: 'deficit', kind: 'deficit', categoryId: null, label: 'From savings', value: deficit });
  }
  const outflows = fold('expense', expenses);
  if (saved.gt(0)) outflows.push({ id: 'saved', kind: 'saved', categoryId: null, label: 'Saved', value: saved });
  const through = total(inflows);
  const hub: Entry = { id: HUB_ID, kind: 'hub', categoryId: null, label: 'Total', value: through };

  const figures = (value: Big) => ({
    amount: value.toFixed(),
    shareOfIncome: income.gt(0) ? percentOf(value, income) : null,
  });
  const node = ({ id, kind, categoryId, label, value, folded }: Entry): MoneyFlowNodeDto => ({
    id,
    kind,
    categoryId,
    label,
    ...figures(value),
    ...(folded && {
      folded: folded.map((entry) => ({ categoryId: entry.categoryId, label: entry.label, ...figures(entry.value) })),
    }),
  });

  return {
    income: income.toFixed(),
    expense: expense.toFixed(),
    saved: saved.toFixed(),
    deficit: deficit.toFixed(),
    nodes: through.gt(0) ? [...inflows, hub, ...outflows].map(node) : [],
    links: [
      ...inflows.map((from) => ({ source: from.id, target: HUB_ID, amount: from.value.toFixed() })),
      ...outflows.map((to) => ({ source: HUB_ID, target: to.id, amount: to.value.toFixed() })),
    ],
  };
}
