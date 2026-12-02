import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { AppSidebar } from '~/components/app-sidebar';
import { BottomNav } from '~/components/bottom-nav';
import { CommandPalette } from '~/components/command-palette';
import { NewTransactionProvider, useNewTransaction } from '~/components/new-transaction-dialog';
import { Button } from '~/components/ui/button';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '~/components/ui/sidebar';
import { getSessionFn, listAccountsFn, listCategoriesFn, listPayeesFn, listTagsFn } from '~/server/api';

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const user = await getSessionFn();
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user };
  },
  loader: async () => {
    const [accounts, categories, tags, payees] = await Promise.all([
      listAccountsFn(),
      listCategoriesFn(),
      listTagsFn(),
      listPayeesFn(),
    ]);
    return { accounts, categories, tags, payees };
  },
  component: AppLayout,
});

function AppLayout() {
  const { user } = Route.useRouteContext();
  const { accounts, categories, tags, payees } = Route.useLoaderData();

  return (
    <NewTransactionProvider accounts={accounts} categories={categories} tags={tags} payees={payees}>
      <SidebarProvider>
        <AppSidebar email={user.email} accounts={accounts} />
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur md:px-8">
            <SidebarTrigger />
            <div className="ml-auto flex items-center gap-2">
              <CommandPalette accounts={accounts} />
              <NewTransactionButton />
            </div>
          </header>
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 py-8 pb-24 md:px-8 md:pb-8">
            <Outlet />
          </main>
          <BottomNav />
        </SidebarInset>
      </SidebarProvider>
    </NewTransactionProvider>
  );
}

function NewTransactionButton() {
  const open = useNewTransaction();
  return (
    <Button size="sm" onClick={open}>
      <Plus aria-hidden="true" />
      <span className="max-sm:sr-only">New transaction</span>
    </Button>
  );
}
