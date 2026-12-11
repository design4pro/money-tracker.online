import { createFileRoute, Outlet, redirect, type ErrorComponentProps } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { AppSidebar } from '~/components/app-sidebar';
import { BaseCurrencyChangeAlert, BaseCurrencyChangeProvider } from '~/components/base-currency-change';
import { BottomNav } from '~/components/bottom-nav';
import { CommandPalette } from '~/components/command-palette';
import { DemoBanner } from '~/components/demo-banner';
import { HideAmountsProvider } from '~/components/hide-amounts';
import {
  NewTransactionProvider,
  useNewTransaction,
  type NewTransactionData,
} from '~/components/new-transaction-dialog';
import { InShell, RouteError, RouteProgress } from '~/components/route-status';
import { ShellSidebarTrigger } from '~/components/sidebar-parts';
import { Button } from '~/components/ui/button';
import { SidebarInset, SidebarProvider } from '~/components/ui/sidebar';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';
import { readSidebarState } from '~/lib/read-sidebar-state';
import { DEFAULT_SIDEBAR_STATE, updateSidebarCookie, type SidebarState } from '~/lib/sidebar-state';
import { sidebarWidthCss } from '~/lib/sidebar-width';
import {
  getSessionFn,
  getSettingsFn,
  listAccountsFn,
  listCategoriesFn,
  listCurrenciesFn,
  listPayeesFn,
  listTagsFn,
  listTransactionTemplatesFn,
} from '~/server/api';

import type { BaseCurrencyChangeDto } from '@mt/shared';

/** The shell's data: what "New transaction" offers, the base currency for the sidebar totals, the sidebar state. */
interface ShellData extends NewTransactionData {
  baseCurrencyCode: string | null;
  /** The newest base currency change, for the alert; null when there is none. */
  baseCurrencyChange: BaseCurrencyChangeDto | null;
  /** The sidebar's balances are the accounts' own funds: less their credit limits. */
  includeCreditLimit: boolean;
  sidebarState: SidebarState;
}

/**
 * The sidebar's CSS variables: the saved width on desktop (20rem by default, so account names fit next to their full
 * balances), never leaving the page panel under 440px, and a 64px icon rail. The phone sheet keeps shadcn's 18rem.
 */
function sidebarStyle(width: number): CSSProperties {
  return { '--sidebar-width': sidebarWidthCss(width), '--sidebar-width-icon': '3rem' } as CSSProperties;
}

/**
 * No width animation while the edge is dragged (`data-resizing`, set by the resize hook) or with reduced motion. Each
 * selector outranks shadcn's single-class `transition-[width]`.
 */
const SIDEBAR_MOTION = [
  'data-[resizing]:**:data-[slot=sidebar-gap]:transition-none',
  'data-[resizing]:**:data-[slot=sidebar-container]:transition-none',
  'motion-reduce:**:data-[slot=sidebar-gap]:transition-none',
  'motion-reduce:**:data-[slot=sidebar-container]:transition-none',
].join(' ');

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const user = await getSessionFn();
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user };
  },
  loader: async (): Promise<ShellData> => {
    const [accounts, categories, tags, payees, currencies, templates, settings] = await Promise.all([
      listAccountsFn(),
      listCategoriesFn(),
      listTagsFn(),
      listPayeesFn(),
      listCurrenciesFn(),
      listTransactionTemplatesFn(),
      // Without it, mixed-currency groups show no total rather than a wrong one, and balances show as they are.
      getSettingsFn().then(
        ({ baseCurrencyCode, includeCreditLimitInStats, baseCurrencyChange }) => ({
          baseCurrencyCode,
          baseCurrencyChange,
          includeCreditLimit: includeCreditLimitInStats,
        }),
        () => ({ baseCurrencyCode: null, baseCurrencyChange: null, includeCreditLimit: false }),
      ),
    ]);
    return { accounts, categories, tags, payees, currencies, templates, ...settings, sidebarState: readSidebarState() };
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
    <Shell email={user.email} demoExpiresAt={user.demoExpiresAt} data={data} sidebarState={data.sidebarState}>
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
  demoExpiresAt,
  data,
  sidebarState,
  children,
}: {
  email?: string;
  /** Set for a demo account: the banner counts down to it. */
  demoExpiresAt?: string | null;
  data?: ShellData;
  sidebarState: SidebarState;
  children: ReactNode;
}) {
  // Runs after every effect below it, the page's and the command palette's included.
  useMarkHydrated();
  // The desktop sidebar's state, saved in `mt_sidebar`, which outlives shadcn's own 7-day cookie.
  const [open, setOpen] = useState(sidebarState.open);
  const [width, setWidth] = useState(sidebarState.width);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    updateSidebarCookie({ open: next });
  };
  const changeWidth = (px: number) => {
    setWidth(px);
    updateSidebarCookie({ width: px });
  };
  const shell = (
    <BaseCurrencyChangeProvider initial={data?.baseCurrencyChange ?? null}>
      <SidebarProvider open={open} onOpenChange={changeOpen} style={sidebarStyle(width)} className={SIDEBAR_MOTION}>
        <RouteProgress />
        <AppSidebar
          email={email}
          accounts={data?.accounts}
          baseCurrencyCode={data?.baseCurrencyCode}
          includeCreditLimit={data?.includeCreditLimit}
          sidebarState={sidebarState}
          width={width}
          onWidthChange={changeWidth}
        />
        {/*
        The page panel stays `canvas`, so cards and tables (`base`) keep standing out from it. Next to the icon rail
        its left margin is 2px instead of shadcn's 8px, because the rail's container is 2px wider than its gap; that
        keeps the same 8px frame as next to the expanded sidebar.
      */}
        <SidebarInset className="min-w-0 md:peer-data-[variant=inset]:bg-background md:peer-data-[variant=inset]:peer-data-[state=collapsed]:peer-data-[collapsible=icon]:ml-0.5">
          {/*
          From 768px the page scrolls under a fixed frame: the header sticks 8px down, and its two shadows draw the
          panel's 1px edge and fill the frame band above it (and its rounded corners) with the sidebar colour, so
          scrolled content never shows above the panel.
        */}
          <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:top-2 md:rounded-t-xl md:border-b-0 md:px-8 md:shadow-[0_0_0_1px_var(--color-border),0_-8px_0_8px_var(--color-sidebar)]">
            <ShellSidebarTrigger />
            <div className="ml-auto flex items-center gap-2">
              <CommandPalette accounts={data?.accounts ?? []} />
              {data && <NewTransactionButton />}
            </div>
          </header>
          <main id="main" tabIndex={-1} className="w-full min-w-0 px-4 py-6 pb-24 md:px-8 md:py-8 md:pb-10">
            {demoExpiresAt && <DemoBanner expiresAt={demoExpiresAt} />}
            <BaseCurrencyChangeAlert />
            <InShell.Provider value={true}>{children}</InShell.Provider>
          </main>
          <BottomNav />
        </SidebarInset>
      </SidebarProvider>
    </BaseCurrencyChangeProvider>
  );
  if (!data) return <HideAmountsProvider initialHidden={sidebarState.amountsHidden}>{shell}</HideAmountsProvider>;
  const { accounts, categories, tags, payees, currencies, templates } = data;
  return (
    <HideAmountsProvider initialHidden={sidebarState.amountsHidden}>
      <NewTransactionProvider
        accounts={accounts}
        categories={categories}
        tags={tags}
        payees={payees}
        currencies={currencies}
        templates={templates}
      >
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
