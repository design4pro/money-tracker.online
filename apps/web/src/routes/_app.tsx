import { createFileRoute, Outlet, redirect, type ErrorComponentProps } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { AppSidebar } from '~/components/app-sidebar';
import { BottomNav } from '~/components/bottom-nav';
import { CommandPalette } from '~/components/command-palette';
import {
  NewTransactionProvider,
  useNewTransaction,
  type NewTransactionData,
} from '~/components/new-transaction-dialog';
import { InShell, RouteError, RouteProgress } from '~/components/route-status';
import { Button } from '~/components/ui/button';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '~/components/ui/sidebar';
import { getSessionFn, listAccountsFn, listCategoriesFn, listPayeesFn, listTagsFn } from '~/server/api';

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const user = await getSessionFn();
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user };
  },
  loader: async (): Promise<NewTransactionData> => {
    const [accounts, categories, tags, payees] = await Promise.all([
      listAccountsFn(),
      listCategoriesFn(),
      listTagsFn(),
      listPayeesFn(),
    ]);
    return { accounts, categories, tags, payees };
  },
  component: AppLayout,
  errorComponent: AppError,
  // Only the layout is split off. The error component ships with the route, because it must render when the
  // network is gone, and then a split-off chunk could not be fetched either.
  codeSplitGroupings: [['component']],
});

function AppLayout() {
  const { user } = Route.useRouteContext();
  const data = Route.useLoaderData();
  return (
    <Shell email={user.email} data={data}>
      <Outlet />
    </Shell>
  );
}

/**
 * The shell's own data failed to load (offline while navigating, say). The error still shows inside the shell, so the
 * navigation stays usable. The accounts list and "New transaction" are left out, since there is nothing to fill them
 * with, and the email too if the session did not load.
 */
function AppError(props: ErrorComponentProps) {
  const { user } = Route.useRouteContext() as { user?: { email: string } };
  return (
    <Shell email={user?.email}>
      <RouteError {...props} />
    </Shell>
  );
}

function Shell({ email, data, children }: { email?: string; data?: NewTransactionData; children: ReactNode }) {
  const shell = (
    <SidebarProvider>
      <RouteProgress />
      <AppSidebar email={email} accounts={data?.accounts} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:px-8">
          <SidebarTrigger />
          <div className="ml-auto flex items-center gap-2">
            <CommandPalette accounts={data?.accounts ?? []} />
            {data && <NewTransactionButton />}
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
  return data ? <NewTransactionProvider {...data}>{shell}</NewTransactionProvider> : shell;
}

/** The app's one primary action. It opens the add-transaction dialog on the current page; below 768px only the icon shows. */
function NewTransactionButton() {
  const open = useNewTransaction();
  return (
    <Button size="sm" className="max-md:size-10 max-md:px-0 max-md:pointer-coarse:size-11" onClick={open}>
      <Plus aria-hidden="true" />
      <span className="max-md:sr-only">New transaction</span>
    </Button>
  );
}
