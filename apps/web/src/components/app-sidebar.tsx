import { Link, useRouter, useRouterState } from '@tanstack/react-router';
import {
  ArrowLeftRight,
  Download,
  LogOut,
  LayoutDashboard,
  type LucideIcon,
  PiggyBank,
  Repeat,
  Settings,
  Shapes,
  Store,
  Tag,
  Target,
  Wallet,
} from 'lucide-react';
import { useEffect } from 'react';
import { Logo } from '~/components/logo';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from '~/components/ui/sidebar';
import { authClient } from '~/lib/auth-client';

import type { AccountDto } from '@mt/shared';

export const NAV_ITEMS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/recurring', label: 'Recurring', icon: Repeat },
  { to: '/budget', label: 'Budget', icon: PiggyBank },
  { to: '/goals', label: 'Goals', icon: Target },
  { to: '/categories', label: 'Categories', icon: Shapes },
  { to: '/tags', label: 'Tags', icon: Tag },
  { to: '/payees', label: 'Payees', icon: Store },
  { to: '/data', label: 'Import and export', icon: Download },
  { to: '/settings', label: 'Settings', icon: Settings },
];

/**
 * Primary navigation. The router sets `aria-current` on the open page; `isActive` fills its row and turns its icon
 * brand orange, as in the bottom navigation.
 */
export function MainNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <nav aria-label="Main">
          <SidebarMenu>
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <SidebarMenuItem key={to}>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === to || pathname.startsWith(`${to}/`)}
                  className="data-[active=true]:[&>svg]:text-brand"
                >
                  <Link to={to}>
                    <Icon aria-hidden="true" />
                    {label}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** Active accounts with their balances; each row opens the transactions of that account. */
export function AccountsNav({ accounts }: { accounts: AccountDto[] }) {
  const active = accounts.filter((account) => account.status === 'active');
  return (
    <SidebarGroup>
      {/* The nav's own label names the landmark; a heading here would duplicate the page's "Accounts" heading. */}
      <SidebarGroupLabel aria-hidden="true">Accounts</SidebarGroupLabel>
      <SidebarGroupContent>
        <nav aria-label="Accounts">
          {active.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">None yet.</p>
          ) : (
            <SidebarMenu>
              {active.map((account) => (
                <SidebarMenuItem key={account.id}>
                  <SidebarMenuButton asChild>
                    {/* The name gives way; the balance never truncates. It sits in a div because the menu
                        button truncates its last span. */}
                    <Link to="/transactions" search={{ accountId: account.id }} className="gap-3">
                      <span className="min-w-0 flex-1 truncate">{account.name}</span>
                      <div className="shrink-0 text-caption text-muted-foreground">
                        <Money amount={account.currentBalance} currency={account.currencyCode} />
                      </div>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          )}
        </nav>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/**
 * The app's sidebar: a sheet on narrow screens, a fixed column from 768px. Without `accounts` (they failed to load)
 * the accounts list is left out rather than shown as empty.
 */
export function AppSidebar({ email, accounts }: { email?: string; accounts?: AccountDto[] }) {
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { setOpenMobile } = useSidebar();

  // A link in the opened sheet navigates away, so the sheet closes with it.
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);

  return (
    <Sidebar>
      <SidebarHeader>
        <Link to="/dashboard" className="rounded-md px-2 py-1">
          <Logo />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <MainNav />
        {accounts && (
          <>
            <SidebarSeparator />
            <AccountsNav accounts={accounts} />
          </>
        )}
      </SidebarContent>
      <SidebarFooter>
        {email && <span className="truncate px-2 text-sm text-muted-foreground">{email}</span>}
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
      </SidebarFooter>
    </Sidebar>
  );
}
