import { createFileRoute, Outlet, redirect, type ErrorComponentProps } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { AppSidebar } from '~/components/app-sidebar';
import { BottomNav } from '~/components/bottom-nav';
import { CommandPalette } from '~/components/command-palette';
import { HideAmountsProvider } from '~/components/hide-amounts';
import {
  NewTransactionProvider,
  useNewTransaction,
  type NewTransactionData,
} from '~/components/new-transaction-dialog';
import { InShell, RouteError, RouteProgress } from '~/components/route-status';
import { Button } from '~/components/ui/button';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '~/components/ui/sidebar';
import { readSidebarState } from '~/lib/read-sidebar-state';
import { DEFAULT_SIDEBAR_STATE, type SidebarState } from '~/lib/sidebar-state';
import { getSessionFn, getSettingsFn, listAccountsFn, listCategoriesFn, listPayeesFn, listTagsFn } from '~/server/api';

/** The shell's data: what "New transaction" offers, the base currency for the sidebar totals, the sidebar state. */
interface ShellData extends NewTransactionData {
  baseCurrencyCode: string | null;
  sidebarState: SidebarState;
}

/** 20rem on desktop, so account names fit next to their full balances. The phone sheet keeps shadcn's 18rem. */
const SIDEBAR_STYLE = { '--sidebar-width': '20rem' } as CSSProperties;

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const user = await getSessionFn();
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user };
  },
  loader: async (): Promise<ShellData> => {
    const [accounts, categories, tags, payees, baseCurrencyCode] = await Promise.all([
      listAccountsFn(),
      listCategoriesFn(),
      listTagsFn(),
      listPayeesFn(),
      // Without it, mixed-currency groups show no total rather than a wrong one.
      getSettingsFn().then(
        (settings) => settings.baseCurrencyCode,
        () => null,
      ),
    ]);
    return { accounts, categories, tags, payees, baseCurrencyCode, sidebarState: readSidebarState() };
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
    <Shell email={user.email} data={data} sidebarState={data.sidebarState}>
      <Outlet />
    </Shell>
  );
}

/**
 * The shell's own data failed to load (offline while navigating, say). The error still shows inside the shell, so the
 * navigation stays usable. The accounts list and "New transaction" are left out, since there is nothing to fill them
 * with, and the email too if the session did not load. The sidebar state still comes from the cookie, so amounts
 * the user hid stay hidden.
 */
function AppError(props: ErrorComponentProps) {
  const { user } = Route.useRouteContext() as { user?: { email: string } };
  return (
    <Shell email={user?.email} sidebarState={errorSidebarState()}>
      <RouteError {...props} />
    </Shell>
  );
}

/** The saved sidebar state, or the default when the cookie cannot be read. */
function errorSidebarState(): SidebarState {
  try {
    return readSidebarState();
  } catch {
    return DEFAULT_SIDEBAR_STATE;
  }
}

function Shell({
  email,
  data,
  sidebarState,
  children,
}: {
  email?: string;
  data?: ShellData;
  sidebarState: SidebarState;
  children: ReactNode;
}) {
  const shell = (
    <SidebarProvider defaultOpen={sidebarState.open} style={SIDEBAR_STYLE}>
      <RouteProgress />
      <AppSidebar
        email={email}
        accounts={data?.accounts}
        baseCurrencyCode={data?.baseCurrencyCode}
        sidebarState={sidebarState}
      />
      {/* The page panel stays `canvas`, so cards and tables (`base`) keep standing out from it. */}
      <SidebarInset className="min-w-0 md:peer-data-[variant=inset]:bg-background">
        {/*
          From 768px the page scrolls under a fixed frame: the header sticks 8px down, and its two shadows draw the
          panel's 1px edge and fill the frame band above it (and its rounded corners) with the sidebar colour, so
          scrolled content never shows above the panel.
        */}
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:top-2 md:rounded-t-xl md:border-b-0 md:px-8 md:shadow-[0_0_0_1px_var(--color-border),0_-8px_0_8px_var(--color-sidebar)]">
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
  if (!data) return <HideAmountsProvider initialHidden={sidebarState.amountsHidden}>{shell}</HideAmountsProvider>;
  const { accounts, categories, tags, payees } = data;
  return (
    <HideAmountsProvider initialHidden={sidebarState.amountsHidden}>
      <NewTransactionProvider accounts={accounts} categories={categories} tags={tags} payees={payees}>
        {shell}
      </NewTransactionProvider>
    </HideAmountsProvider>
  );
}

/** The app's one primary action. It opens the add-transaction dialog on the current page; below 768px only the icon shows. */
function NewTransactionButton() {
  const open = useNewTransaction();
  return (
    <Button size="sm" className="max-md:size-9 max-md:px-0 max-md:pointer-coarse:size-11" onClick={open}>
      <Plus aria-hidden="true" />
      <span className="max-md:sr-only">New transaction</span>
    </Button>
  );
}
