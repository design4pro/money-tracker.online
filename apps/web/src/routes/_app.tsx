import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useRouterState,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { AppSidebar } from '~/components/app-sidebar';
import { BottomNav } from '~/components/bottom-nav';
import { CommandPalette } from '~/components/command-palette';
import { InShell, RouteError, RouteProgress } from '~/components/route-status';
import { Button } from '~/components/ui/button';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '~/components/ui/sidebar';
import { getSessionFn, listAccountsFn } from '~/server/api';

import type { AccountDto } from '@mt/shared';

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const user = await getSessionFn();
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user };
  },
  loader: async () => ({ accounts: await listAccountsFn() }),
  component: AppLayout,
  errorComponent: AppError,
  // Only the layout is split off. The error component ships with the route, because it must render when the
  // network is gone, and then a split-off chunk could not be fetched either.
  codeSplitGroupings: [['component']],
});

function AppLayout() {
  const { user } = Route.useRouteContext();
  const { accounts } = Route.useLoaderData();
  return (
    <Shell email={user.email} accounts={accounts}>
      <Outlet />
    </Shell>
  );
}

/**
 * The shell's own data failed to load (offline while navigating, say). The error still shows inside the shell, so the
 * navigation stays usable; the accounts list is left out, and the email too if the session did not load.
 */
function AppError(props: ErrorComponentProps) {
  const { user } = Route.useRouteContext() as { user?: { email: string } };
  return (
    <Shell email={user?.email}>
      <RouteError {...props} />
    </Shell>
  );
}

function Shell({ email, accounts, children }: { email?: string; accounts?: AccountDto[]; children: ReactNode }) {
  const onTransactions = useRouterState({ select: (state) => state.location.pathname === '/transactions' });

  return (
    <SidebarProvider>
      <RouteProgress />
      <AppSidebar email={email} accounts={accounts} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:px-8">
          <SidebarTrigger />
          <div className="ml-auto flex items-center gap-2">
            <CommandPalette accounts={accounts ?? []} />
            {/* The app's one primary action: it opens the add-transaction dialog on the Transactions page. On that
                page it keeps the current view, so the dialog preselects the account being viewed. */}
            <Button asChild size="sm" className="max-md:size-10 max-md:px-0 max-md:pointer-coarse:size-11">
              <Link
                to="/transactions"
                search={(prev) => (onTransactions ? { ...prev, trashed: undefined, new: true } : { new: true })}
                aria-label="New transaction"
              >
                <Plus aria-hidden="true" />
                <span className="max-md:sr-only">New transaction</span>
              </Link>
            </Button>
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 pb-24 md:px-8 md:py-8 md:pb-10"
        >
          <InShell.Provider value={true}>{children}</InShell.Provider>
        </main>
        <BottomNav />
      </SidebarInset>
    </SidebarProvider>
  );
}
