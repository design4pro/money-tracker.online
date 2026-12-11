import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CashFlowWidget } from '~/components/dashboard/cash-flow-widget';
import { CategoriesWatchlistWidget } from '~/components/dashboard/categories-watchlist-widget';
import { DASHBOARD_LAYOUT, DashboardGrid } from '~/components/dashboard/dashboard-grid';
import { ExpensesStructureWidget } from '~/components/dashboard/expenses-structure-widget';
import { LatestTransactionsWidget } from '~/components/dashboard/latest-transactions-widget';
import { NetWorthWidget } from '~/components/dashboard/net-worth-widget';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { moneyWidthEm } from '~/components/money';
import { MonthNav } from '~/components/month-nav';
import { DASHBOARD_WIDGETS, move, resolveLayout, setVisible, type DashboardWidgetId } from '~/lib/dashboard-layout';

import type {
  AccountDto,
  CategoryDto,
  CategoryMonthlyDto,
  OverviewDto,
  PayeeDto,
  SpendingByCategoryDto,
  TagDto,
  TransactionDto,
  TransactionGroupDto,
} from '@mt/shared';

import { renderPage } from './render-page';

// jsdom has no layout, so Recharts' ResponsiveContainer would draw nothing.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
}));

const overview: OverviewDto = {
  month: '2026-03',
  currencyCode: 'USD',
  netWorth: '1484.5',
  totals: { month: '2026-03', income: '1010', expense: '95.5', net: '914.5' },
  byCategory: [
    { categoryId: 'c1', amount: '50.5' },
    { categoryId: null, amount: '15' },
  ],
  trend: [
    { month: '2026-02', income: '0', expense: '30', net: '-30' },
    { month: '2026-03', income: '1010', expense: '95.5', net: '914.5' },
  ],
  netWorthTrend: [
    { month: '2026-02', netWorth: '570' },
    { month: '2026-03', netWorth: '1484.5' },
  ],
};

const categories = [{ id: 'c1', name: 'Food', parentId: null, type: 'custom', archived: false }] as CategoryDto[];

describe('WidgetCard', () => {
  it('is a region named by its level-2 title, with its action in the header', async () => {
    await renderPage(
      <div data-testid="page">
        <WidgetCard id="net-worth" title="Net worth" action={<WidgetLink to="/accounts" label="Open accounts" />}>
          <p>Body</p>
        </WidgetCard>
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Net worth' });
    expect(region).toHaveAttribute('data-widget', 'net-worth');
    expect(within(region).getByRole('heading', { level: 2, name: 'Net worth' })).toBeInTheDocument();
    expect(within(region).getByText('Body')).toBeInTheDocument();
    const link = within(region).getByRole('link', { name: 'Open accounts' });
    expect(link).toHaveAttribute('href', '/accounts');
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('leaves the action out when there is none', async () => {
    await renderPage(
      <div data-testid="page">
        <WidgetCard id="cash-flow" title="Cash flow">
          <p>Body</p>
        </WidgetCard>
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Cash flow' });
    expect(region.querySelector('[data-slot="card-action"]')).toBeNull();
  });

  it('keeps the search of a widget link', async () => {
    await renderPage(
      <div data-testid="page">
        <WidgetLink to="/analytics" search={{ month: '2026-03' }} label="Open analytics" />
      </div>,
    );
    expect(screen.getByRole('link', { name: 'Open analytics' })).toHaveAttribute('href', '/analytics?month=2026-03');
  });
});

describe('NetWorthWidget', () => {
  it("shows today's net worth, the month's change and the month-end values, newest first", async () => {
    await renderPage(
      <div data-testid="page">
        <NetWorthWidget overview={overview} />
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Net worth' });
    expect(region).toHaveTextContent('TodayUSD 1,484.50');
    const change = within(region).getByRole('group', { name: 'Change in March 2026' });
    expect(change).toHaveTextContent('+USD 914.50');
    expect(within(change).getByText('+160.4%')).toHaveAttribute('data-variant', 'success');
    const table = within(region).getByRole('table', { name: 'Net worth at month end' });
    const rows = within(table).getAllByRole('rowheader');
    expect(rows.map((row) => row.textContent)).toEqual(['March 2026', 'February 2026']);
    expect(within(table).getByRole('row', { name: /February 2026/ })).toHaveTextContent('USD 570.00');
    expect(within(region).getByRole('link', { name: 'Open accounts' })).toHaveAttribute('href', '/accounts');
  });

  it('shows a fall as a danger badge, and no badge when the month before was 0', async () => {
    const fall = {
      ...overview,
      netWorthTrend: [
        { month: '2026-02', netWorth: '200' },
        { month: '2026-03', netWorth: '150' },
      ],
    };
    const { unmount } = await renderPage(
      <div data-testid="page">
        <NetWorthWidget overview={fall} />
      </div>,
    );
    expect(screen.getByText('\u221225%')).toHaveAttribute('data-variant', 'danger');
    unmount();

    const fromZero = { ...overview, netWorthTrend: [{ month: '2026-02', netWorth: '0' }, overview.netWorthTrend[1]!] };
    await renderPage(
      <div data-testid="page">
        <NetWorthWidget overview={fromZero} />
      </div>,
    );
    const change = screen.getByRole('group', { name: 'Change in March 2026' });
    expect(change).toHaveTextContent('+USD 1,484.50');
    expect(change.querySelector('[data-slot="badge"]')).toBeNull();
  });

  it('shows no change when the month is the first of its trend or not in it', async () => {
    const { unmount } = await renderPage(
      <div data-testid="page">
        <NetWorthWidget overview={{ ...overview, netWorthTrend: [overview.netWorthTrend[1]!] }} />
      </div>,
    );
    expect(screen.getByRole('region', { name: 'Net worth' })).toHaveTextContent('TodayUSD 1,484.50');
    expect(screen.queryByRole('group', { name: /Change in/ })).not.toBeInTheDocument();
    unmount();

    await renderPage(
      <div data-testid="page">
        <NetWorthWidget overview={{ ...overview, month: '2026-04' }} />
      </div>,
    );
    expect(screen.queryByRole('group', { name: /Change in/ })).not.toBeInTheDocument();
  });

  it('subtracts the month ends with big.js, and shows a fall below zero', async () => {
    await renderPage(
      <div data-testid="page">
        <NetWorthWidget
          overview={{
            ...overview,
            netWorth: '-172445.52',
            netWorthTrend: [
              { month: '2026-02', netWorth: '0.1' },
              { month: '2026-03', netWorth: '-0.2' },
            ],
          }}
        />
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Net worth' });
    expect(region).toHaveTextContent('Today\u2212USD 172,445.52');
    const change = within(region).getByRole('group', { name: 'Change in March 2026' });
    expect(change).toHaveTextContent('\u2212USD 0.30');
    expect(within(change).getByText('\u2212300%')).toHaveAttribute('data-variant', 'danger');
  });

  it('prints figures in a base currency with no decimals and in one with three', async () => {
    const { unmount } = await renderPage(
      <div data-testid="page">
        <NetWorthWidget
          overview={{
            ...overview,
            currencyCode: 'JPY',
            netWorth: '150000',
            netWorthTrend: [
              { month: '2026-02', netWorth: '100000' },
              { month: '2026-03', netWorth: '150000' },
            ],
          }}
        />
      </div>,
    );
    let region = screen.getByRole('region', { name: 'Net worth' });
    expect(region).toHaveTextContent('TodayJPY 150,000');
    expect(within(region).getByRole('group', { name: 'Change in March 2026' })).toHaveTextContent('+JPY 50,000');
    expect(within(region).getByText('+50%')).toBeInTheDocument();
    unmount();

    await renderPage(
      <div data-testid="page">
        <NetWorthWidget
          overview={{
            ...overview,
            currencyCode: 'KWD',
            netWorth: '1.125',
            netWorthTrend: [
              { month: '2026-02', netWorth: '1' },
              { month: '2026-03', netWorth: '1.125' },
            ],
          }}
        />
      </div>,
    );
    region = screen.getByRole('region', { name: 'Net worth' });
    expect(region).toHaveTextContent('TodayKWD 1.125');
    expect(within(region).getByRole('group', { name: 'Change in March 2026' })).toHaveTextContent('+KWD 0.125');
    expect(within(region).getByText('+12.5%')).toBeInTheDocument();
  });

  it('keeps the last six months in its table', async () => {
    const months = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05'];
    await renderPage(
      <div data-testid="page">
        <NetWorthWidget
          overview={{
            ...overview,
            month: '2026-05',
            netWorthTrend: months.map((month) => ({ month, netWorth: '10' })),
          }}
        />
      </div>,
    );
    const table = screen.getByRole('table', { name: 'Net worth at month end' });
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((row) => row.textContent),
    ).toEqual(['May 2026', 'April 2026', 'March 2026', 'February 2026', 'January 2026', 'December 2025']);
  });

  it('becomes a two-line list below a 21rem table: the month on one line, its amount under it', async () => {
    await renderPage(
      <div data-testid="page">
        <NetWorthWidget overview={overview} />
      </div>,
    );
    const table = screen.getByRole('table', { name: 'Net worth at month end' });
    // Container queries do not run in jsdom, so this checks the classes that pick the layout.
    expect(table.closest('[data-slot="table-container"]')!.parentElement!.className).toMatch(/(^| )@container( |$)/);
    expect(table.className).toContain('@max-[21rem]:block');
    expect(table.querySelector('thead')!.className).toContain('@max-[21rem]:sr-only');
    for (const header of within(table).getAllByRole('rowheader')) {
      expect(header.className).not.toContain('whitespace-normal');
      expect(header.closest('tr')!.className).toContain('@max-[21rem]:grid');
    }
  });
});

/** The figure a `dl` lists under `label`: the `dd` after the `dt` with that text. */
function figure(container: HTMLElement, label: string): HTMLElement {
  const term = within(container).getByText(label, { selector: 'dt' });
  const value = term.nextElementSibling;
  expect(value?.tagName).toBe('DD');
  return value as HTMLElement;
}

describe('CashFlowWidget', () => {
  it("shows the month's net result, its change, income, expenses and the share saved", async () => {
    await renderPage(
      <div data-testid="page">
        <CashFlowWidget overview={overview} />
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Cash flow' });
    expect(region).toHaveTextContent('March 2026+USD 914.50');
    expect(within(region).getByText('+3,148.3%')).toHaveAttribute('data-variant', 'success');
    expect(region).toHaveTextContent('vs previous month');
    const figures = figure(region, 'Income');
    expect(figures).toHaveTextContent('+USD 1,010.00');
    expect(figure(region, 'Expenses')).toHaveTextContent('\u2212USD 95.50');
    expect(figure(region, 'Saved')).toHaveTextContent('90.5%');
    expect(within(region).getByRole('link', { name: 'Open analytics' })).toHaveAttribute(
      'href',
      '/analytics?month=2026-03',
    );
  });

  it('says there is no share saved without income', async () => {
    const noIncome = { ...overview, totals: { month: '2026-03', income: '0', expense: '20', net: '-20' } };
    await renderPage(
      <div data-testid="page">
        <CashFlowWidget overview={noIncome} />
      </div>,
    );
    const saved = figure(document.body, 'Saved');
    expect(saved).toHaveTextContent('—');
    expect(saved).toHaveTextContent('no income');
  });

  it('prints a negative share saved with the true minus', async () => {
    const overspent = { ...overview, totals: { month: '2026-03', income: '100', expense: '150', net: '-50' } };
    await renderPage(
      <div data-testid="page">
        <CashFlowWidget overview={overspent} />
      </div>,
    );
    expect(figure(document.body, 'Saved').textContent).toBe('−50%');
  });

  it('lists every month of the chart in a table, newest first, without the net worth', async () => {
    await renderPage(
      <div data-testid="page">
        <CashFlowWidget overview={overview} />
      </div>,
    );
    const table = screen.getByRole('table', { name: 'Income and expenses by month' });
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((row) => row.textContent),
    ).toEqual(['March 2026', 'February 2026']);
    expect(within(table).queryByRole('columnheader', { name: 'Net worth at month end' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Income and expenses by month chart')).toBeInTheDocument();
  });

  it("sizes In's box from the widest In of the months, the same whether amounts show or are hidden", async () => {
    const wide = {
      ...overview,
      trend: [...overview.trend, { month: '2026-04', income: '98765.5', expense: '0', net: '98765.5' }],
    };
    const inBox = async (hidden: boolean) => {
      const { unmount } = await renderPage(
        <HideAmountsProvider initialHidden={hidden}>
          <div data-testid="page">
            <CashFlowWidget overview={wide} />
          </div>
        </HideAmountsProvider>,
      );
      const table = screen.getByRole('table', { name: 'Income and expenses by month' });
      const style = table.style.getPropertyValue('--in-box');
      // While hidden "••••" sits at the box's left edge, so its place says nothing about the amount's length.
      const box = within(table).getAllByRole('row')[1]!.querySelectorAll('td')[0]!.querySelector('span:last-child')!;
      unmount();
      return { style, left: box.className.includes(':text-left') };
    };
    const em = moneyWidthEm('98765.5', 'USD').toFixed(2);
    expect(await inBox(false)).toEqual({ style: `min(10rem, ${em}em)`, left: false });
    expect(await inBox(true)).toEqual({ style: `min(10rem, ${em}em)`, left: true });
  });

  it('says so when no month had income or expenses, and keeps the figures', async () => {
    const quiet = {
      ...overview,
      totals: { month: '2026-03', income: '0', expense: '0', net: '0' },
      trend: overview.trend.map((m) => ({ ...m, income: '0', expense: '0', net: '0' })),
    };
    await renderPage(
      <div data-testid="page">
        <CashFlowWidget overview={quiet} />
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Cash flow' });
    expect(region).toHaveTextContent('No income or expenses in the last 2 months.');
    expect(within(region).getByRole('link', { name: 'Add one on Transactions' })).toHaveAttribute(
      'href',
      '/transactions',
    );
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
    expect(within(region).queryByLabelText('Income and expenses by month chart')).not.toBeInTheDocument();
    expect(figure(region, 'Income')).toHaveTextContent('USD 0.00');
  });

  it('switches between 6 and 12 months through the URL', async () => {
    const { router, unmount } = await renderPage(
      <div data-testid="page">
        <CashFlowWidget overview={overview} />
      </div>,
      '/dashboard?month=2026-03',
    );
    const group = screen.getByRole('radiogroup', { name: 'Months shown' });
    expect(within(group).getByRole('radio', { name: '6 months' })).toHaveAttribute('data-state', 'on');
    await userEvent.click(within(group).getByRole('radio', { name: '12 months' }));
    expect(router.state.location.search).toEqual({ month: '2026-03', months: 12 });
    unmount();

    const twelve = await renderPage(
      <div data-testid="page">
        <CashFlowWidget overview={overview} months={12} />
      </div>,
      '/dashboard?month=2026-03&months=12',
    );
    const radio = screen.getByRole('radio', { name: '12 months' });
    expect(radio).toHaveAttribute('data-state', 'on');
    // A click on the item that is already on changes nothing.
    await userEvent.click(radio);
    expect(twelve.router.state.location.search).toEqual({ month: '2026-03', months: 12 });
    await userEvent.click(screen.getByRole('radio', { name: '6 months' }));
    expect(twelve.router.state.location.search).toEqual({ month: '2026-03' });
  });
});

describe('MonthNav', () => {
  it("keeps the page's other search parameters when it changes the month", async () => {
    await renderPage(
      <div data-testid="page">
        <MonthNav to="/dashboard" month="2026-03" />
      </div>,
      '/dashboard?month=2026-03&months=12',
    );
    expect(screen.getByRole('link', { name: 'Previous month' })).toHaveAttribute(
      'href',
      '/dashboard?month=2026-02&months=12',
    );
    expect(screen.getByRole('link', { name: 'Next month' })).toHaveAttribute(
      'href',
      '/dashboard?month=2026-04&months=12',
    );
  });
});

describe('ExpensesStructureWidget', () => {
  it("shows the month's total spending, a ring with the total in its centre and a table of categories", async () => {
    await renderPage(
      <div data-testid="page">
        <ExpensesStructureWidget overview={overview} categories={categories} comparison={null} />
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Expenses structure' });
    expect(region).toHaveTextContent('March 2026USD 65.50');
    const ring = within(region).getByRole('img', { name: 'Spending structure chart' });
    // The centre repeats the headline for the eye only.
    const centre = ring.nextElementSibling as HTMLElement;
    expect(centre).toHaveAttribute('aria-hidden', 'true');
    expect(centre).toHaveTextContent('TotalUSD 65.50');
    const table = within(region).getByRole('table', { name: 'Spending by category' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual(['Food77.1%USD\u00a050.50', 'No category22.9%USD\u00a015.00']);
    for (const row of rows) expect(row.querySelector('[aria-hidden="true"].size-3')).not.toBeNull();
    expect(within(table).getByRole('rowheader', { name: 'Food' })).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: 'Open analytics' })).toHaveAttribute(
      'href',
      '/analytics?month=2026-03',
    );
  });

  describe('with last month for comparison', () => {
    const comparison: SpendingByCategoryDto = {
      month: '2026-03',
      previousMonth: '2026-02',
      currencyCode: 'USD',
      total: '65.5',
      previousTotal: '100',
      categories: [
        { categoryId: 'c1', amount: '50.5', previousAmount: '40' },
        { categoryId: null, amount: '15', previousAmount: '0' },
        { categoryId: 'c2', amount: '0', previousAmount: '60' },
      ],
    };
    const badge = (element: HTMLElement) => element.querySelector<HTMLElement>('[data-slot="badge"]')!;

    it('adds a "vs last month" column: a rise is danger, New is outline, and the headline compares the totals', async () => {
      await renderPage(
        <div data-testid="page">
          <ExpensesStructureWidget overview={overview} categories={categories} comparison={comparison} />
        </div>,
      );
      const region = screen.getByRole('region', { name: 'Expenses structure' });
      const table = within(region).getByRole('table', { name: 'Spending by category' });
      expect(within(table).getByRole('columnheader', { name: 'vs last month' })).toBeInTheDocument();
      const [food, none] = within(table).getAllByRole('row').slice(1);
      expect(food!.textContent).toBe('Food77.1%+26.3%USD 50.50');
      expect(badge(food!).className).toContain('text-danger');
      expect(none!.textContent).toBe('No category22.9%NewUSD 15.00');
      expect(badge(none!).className).toContain('border-border');

      // 65.50 against 100.00 is a fall of 34.5%, which is good news for spending.
      const headline = within(region).getByRole('group', { name: 'Total against the previous month' });
      expect(headline).toHaveTextContent('−34.5%vs previous month');
      expect(badge(headline).className).toContain('text-success');
    });

    it('sums the previous amounts of the categories inside "Other"', async () => {
      const byCategory = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => ({
        categoryId: id,
        amount: String(80 - i * 10),
      }));
      const rows = byCategory.map((row) => ({ ...row, previousAmount: '10' }));
      await renderPage(
        <div data-testid="page">
          <ExpensesStructureWidget
            overview={{ ...overview, byCategory }}
            categories={categories}
            comparison={{ ...comparison, previousTotal: '80', categories: rows }}
          />
        </div>,
      );
      const table = screen.getByRole('table', { name: 'Spending by category' });
      // g and h (20 + 10 now) against 10 + 10 before: +50%.
      expect(within(table).getByRole('row', { name: /Other/ })).toHaveTextContent('+50%');
    });

    it('keeps the badges while amounts are hidden', async () => {
      await renderPage(
        <HideAmountsProvider initialHidden={true}>
          <div data-testid="page">
            <ExpensesStructureWidget overview={overview} categories={categories} comparison={comparison} />
          </div>
        </HideAmountsProvider>,
      );
      const table = screen.getByRole('table', { name: 'Spending by category' });
      const food = within(table).getAllByRole('row')[1]!;
      expect(food).toHaveTextContent('+26.3%');
      expect(food).not.toHaveTextContent('50.50');
    });

    it('shows no column and no badge without a comparison', async () => {
      await renderPage(
        <div data-testid="page">
          <ExpensesStructureWidget overview={overview} categories={categories} comparison={null} />
        </div>,
      );
      const region = screen.getByRole('region', { name: 'Expenses structure' });
      expect(within(region).queryByRole('columnheader', { name: 'vs last month' })).not.toBeInTheDocument();
      expect(region.querySelector('[data-slot="badge"]')).toBeNull();
    });
  });

  it('shows a tiny but real share as "<0.1%"', async () => {
    const byCategory = [
      { categoryId: null, amount: '100000' },
      { categoryId: 'c1', amount: '5' },
    ];
    await renderPage(
      <div data-testid="page">
        <ExpensesStructureWidget overview={{ ...overview, byCategory }} categories={categories} comparison={null} />
      </div>,
    );
    const table = screen.getByRole('table', { name: 'Spending by category' });
    expect(within(table).getByRole('row', { name: /Food/ })).toHaveTextContent('<0.1%');
  });

  it('says so when nothing was spent', async () => {
    await renderPage(
      <div data-testid="page">
        <ExpensesStructureWidget overview={{ ...overview, byCategory: [] }} categories={categories} comparison={null} />
      </div>,
    );
    const region = screen.getByRole('region', { name: 'Expenses structure' });
    expect(region).toHaveTextContent('No spending this month.');
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
    expect(within(region).queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('CategoriesWatchlistWidget', () => {
  const months = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'];
  const series = (amounts: string[]) => months.map((month, i) => ({ month, amount: amounts[i]! }));
  const monthly: CategoryMonthlyDto = {
    months,
    currencyCode: 'USD',
    selection: 'top',
    categories: [
      { categoryId: 'c1', series: series(['0', '10', '20', '30', '40', '50.5']) },
      { categoryId: 'c2', series: series(['5', '5', '5', '5', '5', '0']) },
      { categoryId: 'c3', series: series(['0', '0', '0', '0', '0', '7']) },
    ],
  };
  const watchlistCategories = [
    ...categories,
    { id: 'c2', name: 'Fun', parentId: null, type: 'custom', archived: false },
    { id: 'c3', name: 'Gifts', parentId: null, type: 'custom', archived: false },
  ] as CategoryDto[];
  const renderWidget = (value: CategoryMonthlyDto | null, hidden = false) =>
    renderPage(
      <HideAmountsProvider initialHidden={hidden}>
        <div data-testid="page">
          <CategoriesWatchlistWidget monthly={value} categories={watchlistCategories} />
        </div>
      </HideAmountsProvider>,
    );

  it('lists each category with a sparkline, this month and the change, and names the selection', async () => {
    await renderWidget(monthly);
    const region = screen.getByRole('region', { name: 'Categories watchlist' });
    expect(region).toHaveTextContent('Top categories, last 6 months');
    const table = within(region).getByRole('table', { name: 'Watched categories by month' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['Food', 'Fun', 'Gifts']);
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    // The trend cell holds only the sparkline's screen-reader list, which the figures below it repeat.
    expect(cells(rows[0]!).at(-2)).toBe('USD 50.50');
    expect(cells(rows[0]!).at(-1)).toBe('+26.3%');
    expect(cells(rows[1]!).at(-1)).toBe('−100%');
    expect(cells(rows[2]!).at(-1)).toBe('New');
    const badge = (row: HTMLElement) => row.querySelector<HTMLElement>('[data-slot="badge"]')!;
    expect(badge(rows[0]!).className).toContain('text-danger');
    expect(badge(rows[1]!).className).toContain('text-success');
    expect(within(region).getByRole('link', { name: 'Open analytics' })).toHaveAttribute(
      'href',
      '/analytics?month=2026-03',
    );
  });

  it('draws each sparkline as a named image with its months for screen readers, and no Tab stop', async () => {
    await renderWidget(monthly);
    const region = screen.getByRole('region', { name: 'Categories watchlist' });
    const food = within(region).getByRole('img', { name: 'Food, last 6 months' });
    expect(food.querySelector('[tabindex="0"]')).toBeNull();
    expect(food.getAttribute('tabindex')).not.toBe('0');
    const list = within(region).getByRole('list', { name: 'Food by month' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'October 2025: USD 0.00',
      'November 2025: USD 10.00',
      'December 2025: USD 20.00',
      'January 2026: USD 30.00',
      'February 2026: USD 40.00',
      'March 2026: USD 50.50',
    ]);
  });

  it('says "Watched" for a chosen list', async () => {
    await renderWidget({ ...monthly, selection: 'chosen' });
    expect(screen.getByRole('region', { name: 'Categories watchlist' })).toHaveTextContent(
      'Watched categories, last 6 months',
    );
  });

  it('keeps the sparklines and the change while amounts are hidden, and masks the amounts', async () => {
    await renderWidget(monthly, true);
    const region = screen.getByRole('region', { name: 'Categories watchlist' });
    expect(within(region).getByRole('img', { name: 'Food, last 6 months' })).toBeInTheDocument();
    expect(region).toHaveTextContent('+26.3%');
    expect(region.textContent).not.toMatch(/[A-Z]{3}\s\d/);
    expect(region.textContent).not.toContain('50.50');
  });

  it('says so when nothing was spent in the window, with a link to add spending', async () => {
    await renderWidget({ ...monthly, categories: [] });
    const region = screen.getByRole('region', { name: 'Categories watchlist' });
    expect(region).toHaveTextContent('No spending in the last 6 months.');
    expect(within(region).getByRole('link', { name: 'Add one on Transactions' })).toHaveAttribute(
      'href',
      '/transactions',
    );
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
  });

  it('says so when the watchlist could not be loaded', async () => {
    await renderWidget(null);
    expect(screen.getByRole('region', { name: 'Categories watchlist' })).toHaveTextContent(
      'The watchlist could not be loaded.',
    );
  });
});

describe('LatestTransactionsWidget', () => {
  const account = (id: string, name: string): AccountDto => ({
    id,
    name,
    category: 'general',
    status: 'active',
    currencyCode: 'USD',
    initialBalance: '0',
    currentBalance: '0',
    refCurrentBalance: '0',
    creditLimit: '0',
    refCreditLimit: '0',
    excludeFromStats: false,
  });
  const accounts = [account('wallet', 'Wallet'), account('savings', 'Savings')];
  const tag = (id: string, name: string): TagDto => ({ id, name, color: '', usage: 1 });
  const tags = [tag('g1', 'household'), tag('g2', 'weekly'), tag('g3', 'shared')];
  const payees: PayeeDto[] = [{ id: 'p1', name: 'Corner shop', aliases: [], usage: 1 }];
  const tx = (over: Partial<TransactionDto>): TransactionDto => ({
    id: 't1',
    accountId: 'wallet',
    categoryId: null,
    currencyCode: 'USD',
    amount: '40',
    refAmount: '40',
    type: 'expense',
    time: '2026-03-02T12:00:00.000Z',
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

  async function renderWidget(recent: TransactionDto[], groups: TransactionGroupDto[] = []) {
    await renderPage(
      <div data-testid="page">
        <LatestTransactionsWidget
          recent={recent}
          groups={groups}
          currency="USD"
          accounts={accounts}
          categories={categories}
          tags={tags}
          payees={payees}
        />
      </div>,
    );
    return screen.getByRole('region', { name: 'Latest transactions' });
  }

  it('names a transaction by its payee, with its category, date, tags and amount', async () => {
    const region = await renderWidget([tx({ payeeId: 'p1', categoryId: 'c1', tagIds: ['g1', 'g2', 'g3'] })]);
    const table = within(region).getByRole('table', { name: 'Newest transactions' });
    const row = within(table).getByRole('row', { name: /Corner shop/ });
    expect(within(row).getByTitle('Corner shop')).toHaveTextContent('Corner shop');
    // The date is in the caption, after the category.
    const date = within(row).getByText('2 Mar 2026');
    expect(date).toHaveAttribute('dateTime', '2026-03-02T12:00:00.000Z');
    expect(date.closest('[data-caption]')).toHaveTextContent(/^Food · 2 Mar 2026$/);
    // One set of badges per line width; CSS (container queries, not run in jsdom) shows one of them.
    const badges = (width: string) => [...row.querySelectorAll(`[data-tags="${width}"]`)].map((set) => set.textContent);
    expect(badges('wide')).toEqual(['household, weekly, +1 more tag']);
    expect(badges('medium')).toEqual(['household, +2 more tags']);
    expect(badges('narrow')).toEqual(['3 tags']);
    expect(row).toHaveTextContent('\u2212USD 40.00');
    expect(within(region).getByRole('link', { name: 'Open transactions' })).toHaveAttribute('href', '/transactions');
  });

  it('opens a popover with every tag of a row in full from its tag group, and Esc returns focus', async () => {
    const user = userEvent.setup();
    const region = await renderWidget([
      tx({ id: 'a', payeeId: 'p1', tagIds: ['g1', 'g2', 'g3'] }),
      tx({ id: 'b', note: 'Coffee' }),
      tx({ id: 'c', note: 'Bus', tagIds: ['g2'] }),
    ]);
    // One button per row with tags, and none for a row without.
    const triggers = within(region).getAllByRole('button');
    expect(triggers).toHaveLength(2);
    expect(triggers[0]).toHaveAttribute('aria-haspopup', 'dialog');
    expect(within(triggers[1]!).queryByText(/more/)).not.toBeInTheDocument();

    // The widget's link, the table (a scroll region), then the first row's tag group.
    await user.tab();
    expect(within(region).getByRole('link', { name: 'Open transactions' })).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(triggers[0]).toHaveFocus();
    await user.keyboard('{Enter}');
    const popover = await screen.findByRole('dialog', { name: 'Tags of Corner shop' });
    expect(within(popover).getByText('Tags')).toBeInTheDocument();
    expect(
      within(popover)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['household', 'weekly', 'shared']);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(triggers[0]).toHaveFocus();
  });

  it('names a transaction without a payee by its category, then its note, with the account under it', async () => {
    const region = await renderWidget([
      tx({ id: 'a', categoryId: 'c1', type: 'income', amount: '300' }),
      tx({ id: 'b', note: 'Coffee' }),
      tx({ id: 'c' }),
    ]);
    const rows = within(region).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^F?Food\s*Wallet\s·\s2\sMar\s2026\+USD\s300\.00/),
      expect.stringMatching(/^C?Coffee\s*Wallet/),
      expect.stringMatching(/^T?Transaction\s*Wallet/),
    ]);
  });

  it('shows a group as one line with its count, dates and net, linking to its transactions', async () => {
    const trip: TransactionGroupDto = {
      id: 'trip',
      name: 'Trip',
      note: null,
      createdAt: '2026-03-01T00:00:00.000Z',
      dateFrom: '2026-03-01T12:00:00.000Z',
      dateTo: '2026-03-04T12:00:00.000Z',
      // More than the two members listed here: the figures are the whole group's.
      summary: { count: 5, income: '0', expense: '120.50', transfers: '0', net: '-120.50' },
    };
    const region = await renderWidget(
      [tx({ id: 'hotel', groupId: 'trip' }), tx({ id: 'museum', groupId: 'trip' }), tx({ id: 'c', note: 'Coffee' })],
      [trip],
    );
    const rows = within(region).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('5 transactions');
    expect(rows[0]).toHaveTextContent('1 Mar 2026 – 4 Mar 2026');
    expect(rows[0]).toHaveTextContent('\u2212USD 120.50');
    expect(within(rows[0]!).getByRole('link', { name: /^Group:\s*Trip$/ })).toHaveAttribute(
      'href',
      '/transactions?groupId=trip',
    );
  });

  it('shows a transfer as one row, from one account to the other, with the amount sent', async () => {
    const region = await renderWidget([
      tx({ id: 'sent', transferId: 'tr1', amount: '100' }),
      tx({ id: 'received', transferId: 'tr1', type: 'income', accountId: 'savings', amount: '100' }),
    ]);
    const rows = within(region).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveAccessibleName(/^Transfer\s*Wallet to Savings\s*· 2 Mar 2026\s*USD\s100\.00/);
    expect(within(rows[0]!).getByText('→')).toHaveAttribute('aria-hidden', 'true');
    expect(rows[0]).not.toHaveTextContent('\u2212USD');
  });

  it('shows a transfer between currencies with the amount sent, in the sending currency, never the base amount', async () => {
    const region = await renderWidget([
      tx({
        id: 'sent',
        transferId: 'fx',
        currencyCode: 'EUR',
        amount: '100',
        refAmount: '430',
        transferCurrencyCode: 'USD',
      }),
      tx({
        id: 'received',
        transferId: 'fx',
        type: 'income',
        accountId: 'savings',
        amount: '107.5',
        refAmount: '430',
        transferCurrencyCode: 'EUR',
      }),
    ]);
    const rows = within(region).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('EUR 100.00');
    expect(rows[0]).not.toHaveTextContent('430');
    expect(rows[0]).not.toHaveTextContent('107.50');
  });

  it('shows an expense in its own currency, with the decimals that currency has', async () => {
    const region = await renderWidget([
      tx({ id: 'yen', currencyCode: 'JPY', amount: '1500', refAmount: '40' }),
      tx({ id: 'dinar', currencyCode: 'KWD', amount: '1.25', refAmount: '16' }),
    ]);
    const rows = within(region).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('\u2212JPY 1,500');
    expect(rows[0]).not.toHaveTextContent('1,500.');
    expect(rows[1]).toHaveTextContent('\u2212KWD 1.250');
  });

  it('says which way a transfer with one listed leg went', async () => {
    const region = await renderWidget([
      tx({ id: 'received', transferId: 'tr1', type: 'income', accountId: 'savings' }),
    ]);
    expect(within(region).getByRole('row', { name: /Transfer/ })).toHaveTextContent('to Savings');
  });

  it('says so when there are no transactions', async () => {
    const region = await renderWidget([]);
    expect(region).toHaveTextContent('No transactions yet.');
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
  });

  it('lists six lines, the sixth shown only from three dashboard columns', async () => {
    const region = await renderWidget(Array.from({ length: 8 }, (_, i) => tx({ id: `t${i}` })));
    const rows = within(region).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(6);
    expect(rows.slice(0, 5).every((row) => !row.className.includes('@6xl/dashboard'))).toBe(true);
    expect(rows[5]!.className).toMatch(/(^| )hidden( |$)/);
    expect(rows[5]!.className).toContain('@6xl/dashboard:table-row');
  });
});

describe('DashboardGrid', () => {
  const children = Object.fromEntries(
    DASHBOARD_WIDGETS.map(({ id }) => [
      id,
      <p key={id} data-testid={`widget-${id}`}>
        {id}
      </p>,
    ]),
  ) as Record<DashboardWidgetId, ReactNode>;
  const renderGrid = async (layout = resolveLayout(null)) => {
    const view = await renderPage(
      <div data-testid="page">
        <DashboardGrid layout={layout}>{children}</DashboardGrid>
      </div>,
    );
    const shown = [...view.container.querySelectorAll('[data-testid^="widget-"]')];
    return {
      shown: shown.map((el) => el.getAttribute('data-testid')!.replace('widget-', '')),
      slot: (id: string) => screen.getByTestId(`widget-${id}`).parentElement!,
      grid: view.container.querySelector('.grid')!,
    };
  };

  it('renders every widget in the default order for the default layout, each in its tuned place', async () => {
    const { shown, slot, grid } = await renderGrid();
    expect(shown).toEqual(DASHBOARD_WIDGETS.map(({ id }) => id));
    for (const { id, place } of DASHBOARD_LAYOUT) expect(slot(id).className).toBe(`min-w-0 ${place}`.trimEnd());
    expect(grid.className).toContain('grid-rows-[');
  });

  it('renders only the visible widgets, in the layout order', async () => {
    const layout = setVisible(move(move(resolveLayout(null), 'cash-flow', -1), 'cash-flow', -1), 'budget', false);
    const { shown } = await renderGrid(layout);
    expect(shown.slice(0, 3)).toEqual(['cash-flow', 'net-worth', 'latest-transactions']);
    expect(shown).not.toContain('budget');
    expect(shown).toHaveLength(DASHBOARD_WIDGETS.length - 1);
  });

  it('flows a custom layout: no fixed start or row span, no row template, every card at its own height', async () => {
    const { slot, grid } = await renderGrid(move(resolveLayout(null), 'goals', -1));
    for (const { id } of DASHBOARD_WIDGETS) {
      const classes = slot(id).className;
      expect(classes, id).not.toMatch(/col-start|row-start|row-span/);
      expect(classes.split(' '), id).toContain('self-start');
    }
    expect(grid.className).not.toContain('grid-rows-[');
    expect(grid.className).not.toContain('grid-flow-dense');
  });

  it('keeps the column spans of the default layout in the flow classes', async () => {
    const { slot } = await renderGrid(setVisible(resolveLayout(null), 'budget', false));
    expect(slot('net-worth').className).toContain('@3xl/dashboard:col-span-2');
    expect(slot('balance-trend').className).toContain('@min-[120rem]/dashboard:col-span-4');
  });

  it('gives each widget a literal flow class made of col-span classes and self-start only', () => {
    for (const { id, flow } of DASHBOARD_LAYOUT) {
      expect(
        flow.split(' ').every((token) => token === 'self-start' || /^@[\w[\]-]+\/dashboard:col-span-\d$/.test(token)),
        id,
      ).toBe(true);
    }
  });
});
