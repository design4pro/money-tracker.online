import { createFileRoute, Link, Outlet, redirect } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { AppSidebar } from '~/components/app-sidebar';
import { BottomNav } from '~/components/bottom-nav';
import { CommandPalette } from '~/components/command-palette';
import { RouteProgress } from '~/components/route-status';
import { Button } from '~/components/ui/button';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '~/components/ui/sidebar';
import { getSessionFn, listAccountsFn } from '~/server/api';

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const user = await getSessionFn();
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user };
  },
  loader: async () => ({ accounts: await listAccountsFn() }),
  component: AppLayout,
});

function AppLayout() {
  const { user } = Route.useRouteContext();
  const { accounts } = Route.useLoaderData();

  return (
    <SidebarProvider>
      <RouteProgress />
      <AppSidebar email={user.email} accounts={accounts} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:px-8">
          <SidebarTrigger />
          <div className="ml-auto flex items-center gap-2">
            <CommandPalette accounts={accounts} />
            {/* The app's one primary action: it opens the add-transaction dialog on the Transactions page. */}
            <Button asChild size="sm" className="max-md:size-10 max-md:px-0 max-md:pointer-coarse:size-11">
              <Link to="/transactions" search={{ new: true }} aria-label="New transaction">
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
          <Outlet />
        </main>
        <BottomNav />
      </SidebarInset>
    </SidebarProvider>
  );
}
