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
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { TooltipProvider } from '~/components/ui/tooltip';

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
