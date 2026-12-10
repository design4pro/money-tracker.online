import { describe, expect, it } from 'vitest';

import { buildMoneyFlow, type MoneyFlowRow } from '../src';

const category = (id: string, parentId: string | null = null, name = id) => ({
  id,
  parentId,
  name,
  type: 'custom' as const,
});

const categories = [
  category('work', null, 'Work'),
  category('salary', 'work', 'Salary'),
  category('bonus', 'salary', 'Bonus'),
  category('food', null, 'Food'),
  category('groceries', 'food', 'Groceries'),
  category('housing', null, 'Housing'),
];

const income = (categoryId: string | null, refAmount: string): MoneyFlowRow => ({
  categoryId,
  type: 'income',
  refAmount,
});
const expense = (categoryId: string | null, refAmount: string): MoneyFlowRow => ({
  categoryId,
  type: 'expense',
  refAmount,
});

describe('buildMoneyFlow', () => {
  it('flows income sources through the hub into root categories and what was saved', () => {
    const rows = [
      income('salary', '1000'),
      income('bonus', '200'),
      income('work', '100'),
      expense('groceries', '200'),
      expense('food', '100'),
      expense('housing', '500'),
    ];

    expect(buildMoneyFlow(rows, categories)).toEqual({
      income: '1300',
      expense: '800',
      saved: '500',
      deficit: '0',
      nodes: [
        { id: 'source:work', kind: 'source', categoryId: 'work', label: 'Work', amount: '1300', shareOfIncome: 100 },
        { id: 'hub', kind: 'hub', categoryId: null, label: 'Total', amount: '1300', shareOfIncome: 100 },
        {
          id: 'expense:housing',
          kind: 'expense',
          categoryId: 'housing',
          label: 'Housing',
          amount: '500',
          shareOfIncome: 38.5,
        },
        { id: 'expense:food', kind: 'expense', categoryId: 'food', label: 'Food', amount: '300', shareOfIncome: 23.1 },
        { id: 'saved', kind: 'saved', categoryId: null, label: 'Saved', amount: '500', shareOfIncome: 38.5 },
      ],
      links: [
        { source: 'source:work', target: 'hub', amount: '1300' },
        { source: 'hub', target: 'expense:housing', amount: '500' },
        { source: 'hub', target: 'expense:food', amount: '300' },
        { source: 'hub', target: 'saved', amount: '500' },
      ],
    });
  });

  const amounts = (rows: MoneyFlowRow[]) =>
    buildMoneyFlow(rows, categories).nodes.map((node) => [node.id, node.amount, node.shareOfIncome]);

  it('shows an overspent range as coming from savings', () => {
    const flow = buildMoneyFlow([income('salary', '100'), expense('housing', '250')], categories);

    expect(flow).toMatchObject({ income: '100', expense: '250', saved: '0', deficit: '150' });
    expect(flow.nodes.map((node) => [node.id, node.kind, node.label, node.amount, node.shareOfIncome])).toEqual([
      ['source:work', 'source', 'Work', '100', 100],
      ['deficit', 'deficit', 'From savings', '150', 150],
      ['hub', 'hub', 'Total', '250', 250],
      ['expense:housing', 'expense', 'Housing', '250', 250],
    ]);
    expect(flow.links).toEqual([
      { source: 'source:work', target: 'hub', amount: '100' },
      { source: 'deficit', target: 'hub', amount: '150' },
      { source: 'hub', target: 'expense:housing', amount: '250' },
    ]);
  });

  it('has no shares without income', () => {
    expect(amounts([expense('housing', '5')])).toEqual([
      ['deficit', '5', null],
      ['hub', '5', null],
      ['expense:housing', '5', null],
    ]);
  });

  it('nets a refund into its category, and makes a category that took in more than it spent a source', () => {
    const flow = buildMoneyFlow(
      [
        income('salary', '1000'),
        expense('salary', '10'),
        expense('housing', '500'),
        income('housing', '80'),
        expense('food', '20'),
        income('food', '20'),
      ],
      categories,
    );

    expect(flow).toMatchObject({ income: '990', expense: '420', saved: '570', deficit: '0' });
    expect(flow.nodes.map((node) => node.id)).toEqual(['source:work', 'hub', 'expense:housing', 'saved']);
  });

  // As in the Expenses structure, which keeps one net figure per assigned category.
  it('nets each assigned category on its own, so one root can be both a source and an expense', () => {
    expect(amounts([expense('food', '100'), income('groceries', '40')])).toEqual([
      ['source:food', '40', 100],
      ['deficit', '60', 150],
      ['hub', '100', 250],
      ['expense:food', '100', 250],
    ]);
  });

  it('keeps income and expenses without a category apart', () => {
    const flow = buildMoneyFlow([income(null, '100'), expense(null, '30')], categories);

    expect(flow.nodes.map((node) => [node.id, node.categoryId, node.label, node.amount])).toEqual([
      ['source:uncategorized', null, 'Uncategorized income', '100'],
      ['hub', null, 'Total', '100'],
      ['expense:uncategorized', null, 'Uncategorized', '30'],
      ['saved', null, 'Saved', '70'],
    ]);
  });

  it('has neither Saved nor From savings when everything was spent', () => {
    expect(amounts([income('salary', '0.3'), expense('food', '0.1'), expense('housing', '0.2')])).toEqual([
      ['source:work', '0.3', 100],
      ['hub', '0.3', 100],
      ['expense:housing', '0.2', 66.7],
      ['expense:food', '0.1', 33.3],
    ]);
  });

  it('is empty without rows', () => {
    expect(buildMoneyFlow([], categories)).toEqual({
      income: '0',
      expense: '0',
      saved: '0',
      deficit: '0',
      nodes: [],
      links: [],
    });
  });

  it('leaves out a side whose rows without a category add up to 0', () => {
    const flow = buildMoneyFlow([income('salary', '100'), income(null, '0'), expense(null, '0')], categories);

    expect(flow.nodes.map((node) => node.id)).toEqual(['source:work', 'hub', 'saved']);
    expect(flow.links).toEqual([
      { source: 'source:work', target: 'hub', amount: '100' },
      { source: 'hub', target: 'saved', amount: '100' },
    ]);
  });

  it('has no nodes and no links when everything adds up to 0', () => {
    expect(buildMoneyFlow([income(null, '0'), expense(null, '0')], categories)).toMatchObject({
      nodes: [],
      links: [],
    });
  });

  describe('folding into Other', () => {
    /** Root categories named after their amount, all on one side. */
    const flowOf = (type: MoneyFlowRow['type'], ...values: number[]) => {
      const ids = values.map((value, i) => `c${i}-${value}`);
      return buildMoneyFlow(
        ids.map((id, i) => ({ categoryId: id, type, refAmount: String(values[i]) })),
        ids.map((id) => category(id)),
      );
    };
    const side = (flow: ReturnType<typeof flowOf>, type: MoneyFlowRow['type']) => {
      const prefix = type === 'income' ? 'source:' : 'expense:';
      return flow.nodes.filter((node) => node.id.startsWith(prefix));
    };

    it.each(['income', 'expense'] as const)('keeps the 8 largest %s nodes and folds the rest', (type) => {
      const flow = flowOf(type, 100, 99, 98, 97, 96, 95, 94, 93, 92, 91);
      const nodes = side(flow, type);
      const other = nodes.at(-1)!;

      expect(nodes.map((node) => node.amount)).toEqual(['100', '99', '98', '97', '96', '95', '94', '93', '183']);
      expect(other).toMatchObject({ kind: 'other', categoryId: null, label: 'Other' });
      expect(other.id).toBe(type === 'income' ? 'source:other' : 'expense:other');
      expect(other.folded?.map((node) => [node.categoryId, node.label, node.amount])).toEqual([
        ['c8-92', 'c8-92', '92'],
        ['c9-91', 'c9-91', '91'],
      ]);
      expect(flow.links.map((link) => (type === 'income' ? link.source : link.target))).toContain(other.id);
    });

    it('keeps a single leftover node instead of wrapping it in Other', () => {
      expect(side(flowOf('expense', 9, 8, 7, 6, 5, 4, 3, 2, 1), 'expense')).toHaveLength(9);
    });

    // Upstream: "folds nodes below 1% of the total into "other" even within topN".
    it('folds nodes under 1 % of their side even when there is room for them', () => {
      const nodes = side(flowOf('income', 10000, 60, 30), 'income');

      expect(nodes.map((node) => node.amount)).toEqual(['10000', '90']);
      expect(nodes[1]!.folded?.map((node) => [node.amount, node.shareOfIncome])).toEqual([
        ['60', 0.6],
        ['30', 0.3],
      ]);
    });

    it('keeps a node of exactly 1 % of its side', () => {
      expect(side(flowOf('expense', 98, 1, 1), 'expense').map((node) => node.amount)).toEqual(['98', '1', '1']);
    });
  });
});
