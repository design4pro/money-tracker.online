import { Link } from '@tanstack/react-router';
import { ArrowLeftRight, LayoutDashboard, PiggyBank, Wallet } from 'lucide-react';

const ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/budget', label: 'Budget', icon: PiggyBank },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
] as const;

/** Thumb-reach shortcuts on narrow screens; the full list stays in the Menu. Targets are 48px tall (WCAG 2.5.8). */
export function BottomNav() {
  return (
    <nav
      aria-label="Quick links"
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {ITEMS.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          className="flex min-h-12 flex-col items-center justify-center gap-0.5 text-xs [&_svg]:size-5"
          activeProps={{ className: 'font-semibold text-accent-text' }}
        >
          <Icon aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
