import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { ListSummaryLine, summaryOfSelected } from '~/components/list-summary';

import type { CategoryDto, ListSummary, TransactionDto } from '@mt/shared';

const summary = (over: Partial<ListSummary> = {}): ListSummary => ({
  count: 3,
  income: '1000',
  expense: '15.5',
  net: '984.5',
  transfers: '0',
  ...over,
});

const line = () => screen.getByRole('group', { name: 'List summary' });

describe('ListSummaryLine', () => {
  it('shows the count and the income, expense and net in the base currency', () => {
    render(<ListSummaryLine summary={summary()} currency="USD" />);
    expect(line()).toHaveTextContent('3 transactions');
    expect(line()).toHaveTextContent(/Income\s*\+USD\s1,000\.00/);
    expect(line()).toHaveTextContent(/Expense\s*−USD\s15\.50/);
    expect(line()).toHaveTextContent(/Net\s*\+USD\s984\.50/);
    expect(line()).not.toHaveTextContent('Transfers');
  });

  it('says "1 transaction" for one', () => {
    render(<ListSummaryLine summary={summary({ count: 1 })} currency="USD" />);
    expect(line()).toHaveTextContent('1 transaction');
    expect(line()).not.toHaveTextContent('1 transactions');
  });

  it('shows Transfers only when they are not zero', () => {
    const { rerender } = render(<ListSummaryLine summary={summary({ transfers: '25' })} currency="USD" />);
    expect(line()).toHaveTextContent(/Transfers\s*USD\s25\.00/);
    rerender(<ListSummaryLine summary={summary({ transfers: '0.00' })} currency="USD" />);
    expect(line()).not.toHaveTextContent('Transfers');
  });

  it('keeps a negative net signed', () => {
    render(<ListSummaryLine summary={summary({ net: '-3.25', income: '5', expense: '8.25' })} currency="USD" />);
    expect(line()).toHaveTextContent(/Net\s*−USD\s3\.25/);
  });

  it('says the figures are of the ticked rows while rows are ticked', () => {
    render(<ListSummaryLine summary={summary({ count: 2 })} currency="USD" selected />);
    expect(line()).toHaveTextContent('2 transactions selected');
  });

  it('masks every amount while amounts are hidden but keeps the count', () => {
    render(
      <HideAmountsProvider initialHidden>
        <ListSummaryLine summary={summary({ transfers: '25' })} currency="USD" />
      </HideAmountsProvider>,
    );
    expect(line()).toHaveTextContent('3 transactions');
    expect(line()).not.toHaveTextContent(/\d\.\d\d/);
    expect(line()).toHaveTextContent('••••');
  });
});

describe('summaryOfSelected', () => {
  const tx = (over: Partial<TransactionDto>): TransactionDto => ({
    id: 't1',
    accountId: 'a1',
    categoryId: null,
    currencyCode: 'USD',
    amount: '10',
    refAmount: '10',
    type: 'expense',
    time: '2026-01-02T00:00:00.000Z',
    note: null,
    isPlanned: false,
    excludeFromStats: false,
    transferId: null,
    originalAmount: null,
    originalCurrencyCode: null,
    transferCurrencyCode: null,
    tagIds: [],
    splits: [],
    groupId: null,
    refund: null,
    payeeId: null,
    recurringId: null,
    occurrenceDate: null,
    ...over,
  });
  const category = (id: string, parentId: string | null = null): CategoryDto => ({
    id,
    name: id,
    color: '#000000',
    type: 'custom',
    archived: false,
    parentId,
  });

  const items = [
    tx({ id: 'a', refAmount: '0.1', amount: '0.1' }),
    tx({ id: 'b', type: 'income', refAmount: '0.2', amount: '0.2' }),
    tx({ id: 'c', refAmount: '5', amount: '5' }),
  ];

  it('sums only the ticked rows, exactly', () => {
    expect(summaryOfSelected(items, new Set(['a', 'b']), {}, [])).toEqual({
      count: 2,
      income: '0.2',
      expense: '0.1',
      net: '0.1',
      transfers: '0',
    });
  });

  it('ignores ticked ids that are not loaded', () => {
    expect(summaryOfSelected(items, new Set(['gone']), {}, []).count).toBe(0);
  });

  it('counts a split row by its share in the filtered category and its subcategories', () => {
    const split = tx({
      id: 's',
      amount: '100',
      refAmount: '50',
      splits: [
        { id: 'p1', categoryId: 'food', amount: '30', note: null },
        { id: 'p2', categoryId: 'cafe', amount: '30', note: null },
        { id: 'p3', categoryId: 'home', amount: '40', note: null },
      ],
    });
    const categories = [category('food'), category('cafe', 'food'), category('home')];
    expect(summaryOfSelected([split], new Set(['s']), { categoryId: 'food' }, categories).expense).toBe('30');
    expect(summaryOfSelected([split], new Set(['s']), {}, categories).expense).toBe('50');
  });

  it('totals ticked rows under a report figure as the list does: netted, per period', () => {
    const part = (day: string, type: 'income' | 'expense', refAmount: string) => ({
      day,
      type,
      categoryId: 'food',
      refAmount,
    });
    const items = [
      { id: 'buy', reportParts: [part('2026-03-05', 'expense', '100')] },
      { id: 'refund', reportParts: [part('2026-04-10', 'income', '30')] },
      { id: 'more', reportParts: [part('2026-04-11', 'expense', '50')] },
    ] as TransactionDto[];
    const all = new Set(['buy', 'refund', 'more']);
    expect(summaryOfSelected(items, all, { measure: 'expense', netPeriod: 'month' }, [])).toEqual({
      count: 3,
      income: '0',
      expense: '120',
      net: '-120',
      transfers: '0',
    });
    // A month's refunds never take it below zero.
    const two = new Set(['buy', 'refund']);
    expect(summaryOfSelected(items, two, { measure: 'expense', netPeriod: 'month' }, []).expense).toBe('100');
    expect(summaryOfSelected(items, two, { measure: 'expense' }, []).expense).toBe('70');
  });
});
