import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { NetWorthWidget } from '~/components/dashboard/net-worth-widget';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { TooltipProvider } from '~/components/ui/tooltip';

import type { OverviewDto } from '@mt/shared';

// jsdom has no layout, so Recharts' ResponsiveContainer would draw nothing.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
}));

/**
 * Renders `ui` as the page at `path` of a router whose other pages are empty, inside the tooltip provider the app's
 * shell gives every page. Resolves once the page shows.
 */
async function renderPage(ui: ReactNode, path = '/dashboard') {
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: '/dashboard', component: () => ui });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>,
  );
  await screen.findByTestId('page');
  return { router, ...view };
}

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
});
