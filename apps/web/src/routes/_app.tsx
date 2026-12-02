import { createFileRoute, Link, Outlet, redirect, useRouter, useRouterState } from '@tanstack/react-router';
import { LogOut, Menu, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AccountsNav, MainNav } from '~/components/app-sidebar';
import { BottomNav } from '~/components/bottom-nav';
import { CommandPalette } from '~/components/command-palette';
import { Logo } from '~/components/logo';
import { Button } from '~/components/ui/button';
import { Separator } from '~/components/ui/separator';
import { authClient } from '~/lib/auth-client';
import { cn } from '~/lib/utils';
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
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [menuOpen, setMenuOpen] = useState(false);

  // A link in the opened menu navigates away, so the menu closes with it.
  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <div className="min-h-dvh md:flex">
      <div className="flex items-center justify-between border-b bg-secondary px-4 py-2 md:hidden">
        <Link to="/dashboard" className="rounded-md">
          <Logo />
        </Link>
        <Button
          variant="outline"
          size="sm"
          aria-expanded={menuOpen}
          aria-controls="sidebar"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          Menu
        </Button>
      </div>
      <aside
        id="sidebar"
        className={cn(
          'flex-col gap-4 border-r bg-secondary p-3 md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 md:overflow-y-auto',
          menuOpen ? 'flex' : 'hidden',
        )}
      >
        <Link to="/dashboard" className="hidden rounded-md px-2 py-1 md:block">
          <Logo />
        </Link>
        <MainNav />
        <Separator />
        <AccountsNav accounts={accounts} />
        <div className="mt-auto grid gap-2 border-t pt-3">
          <span className="truncate px-2 text-sm text-muted-foreground">{user.email}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await authClient.signOut();
              await router.invalidate();
              await router.navigate({ to: '/login' });
            }}
          >
            <LogOut aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-10 hidden items-center justify-end border-b bg-background/95 px-8 py-2 backdrop-blur md:flex">
          <CommandPalette accounts={accounts} />
          <Button asChild size="sm" className="ml-2">
            <Link to="/transactions">
              <Plus aria-hidden="true" />
              New transaction
            </Link>
          </Button>
        </div>
        <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 pb-24 md:px-8 md:pb-8">
          <Outlet />
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
