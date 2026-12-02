import { createFileRoute, Link, Outlet, redirect, useRouter } from '@tanstack/react-router';
import { Logo } from '~/components/logo';
import { Button } from '~/components/ui/button';
import { authClient } from '~/lib/auth-client';
import { getSessionFn } from '~/server/api';

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const user = await getSessionFn();
    if (!user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user };
  },
  component: AppLayout,
});

const linkClass = 'rounded-md px-3 py-2 text-sm font-medium hover:bg-accent';
const activeClass = { className: 'bg-accent' };

function AppLayout() {
  const { user } = Route.useRouteContext();
  const router = useRouter();

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-3">
          <Link to="/accounts" className="mr-4 rounded-md">
            <Logo />
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-1">
            <Link to="/dashboard" className={linkClass} activeProps={activeClass}>
              Dashboard
            </Link>
            <Link to="/accounts" className={linkClass} activeProps={activeClass}>
              Accounts
            </Link>
            <Link to="/transactions" className={linkClass} activeProps={activeClass}>
              Transactions
            </Link>
            <Link to="/recurring" className={linkClass} activeProps={activeClass}>
              Recurring
            </Link>
            <Link to="/budget" className={linkClass} activeProps={activeClass}>
              Budget
            </Link>
            <Link to="/goals" className={linkClass} activeProps={activeClass}>
              Goals
            </Link>
            <Link to="/categories" className={linkClass} activeProps={activeClass}>
              Categories
            </Link>
            <Link to="/tags" className={linkClass} activeProps={activeClass}>
              Tags
            </Link>
            <Link to="/payees" className={linkClass} activeProps={activeClass}>
              Payees
            </Link>
            <Link to="/data" className={linkClass} activeProps={activeClass}>
              Import and export
            </Link>
            <Link to="/settings" className={linkClass} activeProps={activeClass}>
              Settings
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="text-sm text-muted-foreground">{user.email}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await authClient.signOut();
                await router.invalidate();
                await router.navigate({ to: '/login' });
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
