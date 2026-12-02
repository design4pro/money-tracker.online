import { Link } from '@tanstack/react-router';
import {
  ArrowLeftRight,
  Download,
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
import { Money } from '~/components/money';
import { cn } from '~/lib/utils';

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

const rowClass =
  'flex min-h-8 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-accent [&_svg]:size-4 [&_svg]:shrink-0';

/** Primary navigation. The current page is marked with `aria-current` (set by the router) and a filled row. */
export function MainNav() {
  return (
    <nav aria-label="Main" className="grid gap-0.5">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <Link key={to} to={to} className={cn(rowClass, 'font-medium')} activeProps={{ className: 'bg-accent' }}>
          <Icon aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Active accounts with their balances; each row opens the transactions of that account. */
export function AccountsNav({ accounts }: { accounts: AccountDto[] }) {
  const active = accounts.filter((account) => account.status === 'active');
  return (
    <nav aria-label="Accounts" className="grid gap-0.5">
      {/* The nav's own label names the landmark; a heading here would duplicate the page's "Accounts" heading. */}
      <p aria-hidden="true" className="px-2 pb-1 text-xs font-medium uppercase text-muted-foreground">
        Accounts
      </p>
      {active.length === 0 ? (
        <p className="px-2 text-sm text-muted-foreground">None yet.</p>
      ) : (
        active.map((account) => (
          <Link
            key={account.id}
            to="/transactions"
            search={{ accountId: account.id }}
            className={cn(rowClass, 'justify-between gap-3')}
          >
            <span className="truncate">{account.name}</span>
            <Money amount={account.currentBalance} currency={account.currencyCode} className="text-xs" />
          </Link>
        ))
      )}
    </nav>
  );
}
