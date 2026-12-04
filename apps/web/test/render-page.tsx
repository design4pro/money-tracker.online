import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { TooltipProvider } from '~/components/ui/tooltip';

/**
 * Renders `ui` as the page at `path` of a router whose other pages are empty, inside the tooltip provider the app's
 * shell gives every page. Resolves once the page shows.
 */
export async function renderPage(ui: ReactNode, path = '/dashboard') {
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
