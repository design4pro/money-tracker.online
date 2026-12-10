import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ExpensesStructureRange } from '~/components/dashboard/expenses-structure-widget';

import type { CategoryDto, SpendingByCategoryRangeDto } from '@mt/shared';

import { renderPage } from './render-page';

const categories = [{ id: 'c1', name: 'Food', parentId: null }] as CategoryDto[];

const spending: SpendingByCategoryRangeDto = {
  from: '2026-01-01',
  to: '2026-03-31',
  previousFrom: '2025-10-01',
  previousTo: '2025-12-31',
  currencyCode: 'USD',
  total: '65.5',
  previousTotal: '100',
  categories: [
    { categoryId: 'c1', amount: '50.5', previousAmount: '40' },
    { categoryId: null, amount: '15', previousAmount: '0' },
    // Spent only in the previous range: it counts in the previous total but has no row.
    { categoryId: 'c2', amount: '0', previousAmount: '60' },
  ],
};

const render = (data: SpendingByCategoryRangeDto) =>
  renderPage(
    <div data-testid="page">
      <ExpensesStructureRange spending={data} categories={categories} />
    </div>,
  );

describe('ExpensesStructureRange', () => {
  it("shows the range's spending as a ring and a table, compared with the previous range", async () => {
    await render(spending);

    const region = screen.getByRole('region', { name: 'Expenses structure' });
    expect(region).toHaveTextContent('1 Jan 2026 – 31 Mar 2026USD 65.50');
    expect(within(region).getByRole('img', { name: 'Spending structure chart' })).toBeInTheDocument();
    const headline = within(region).getByRole('group', { name: 'Total against the previous range' });
    expect(headline).toHaveTextContent('−34.5%vs 1 Oct 2025 – 31 Dec 2025');
    const table = within(region).getByRole('table', { name: 'Spending by category' });
    expect(within(table).getByRole('columnheader', { name: 'vs previous' })).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.textContent!.replaceAll(' ', ' ')),
    ).toEqual(['Food77.1%+26.3%USD 50.50', 'No category22.9%NewUSD 15.00']);
    expect(within(region).queryByRole('link')).not.toBeInTheDocument();
  });

  it('says so when nothing was spent in the range', async () => {
    await render({ ...spending, total: '0', categories: [spending.categories[2]!] });

    const region = screen.getByRole('region', { name: 'Expenses structure' });
    expect(region).toHaveTextContent('No spending in this range.');
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
  });
});
