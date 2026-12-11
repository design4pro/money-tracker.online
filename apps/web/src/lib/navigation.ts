import {
  ArrowLeftRight,
  CalendarRange,
  ChartColumn,
  Gauge,
  LayoutDashboard,
  type LucideIcon,
  PiggyBank,
  Repeat,
  Settings,
  Target,
  Wallet,
} from 'lucide-react';

export interface NavLink {
  to: string;
  label: string;
}

export interface NavItem extends NavLink {
  icon: LucideIcon;
  /** A section without a page of its own: the sidebar opens it, the bottom bar goes to `to`, its first child. */
  children?: (NavLink & { icon: LucideIcon })[];
}

export const PLANNING_LINKS: (NavLink & { icon: LucideIcon })[] = [
  { to: '/budget', label: 'Budget', icon: PiggyBank },
  { to: '/goals', label: 'Goals', icon: Target },
  { to: '/trackers', label: 'Trackers', icon: Gauge },
  { to: '/recurring', label: 'Recurring', icon: Repeat },
];

/** The pages of the Transactions section, as its section nav names them. */
export const TRANSACTIONS_LINKS: NavLink[] = [
  { to: '/transactions', label: 'Transactions' },
  { to: '/transaction-groups', label: 'Groups' },
  { to: '/transactions/automations', label: 'Automations' },
];

/** The sidebar's main navigation and the bottom bar, in that order. */
export const MAIN_NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/budget', label: 'Planning', icon: CalendarRange, children: PLANNING_LINKS },
  { to: '/analytics', label: 'Analytics', icon: ChartColumn },
];

/** The tabs of the Analytics page, each a page of its own. */
export const ANALYTICS_TABS: NavLink[] = [
  { to: '/analytics', label: 'Cash flow' },
  { to: '/analytics/net-worth', label: 'Net worth' },
  { to: '/analytics/reports', label: 'Reports' },
];

/** The Settings sub-pages, as the section nav names them. */
export const SETTINGS_LINKS: NavLink[] = [
  { to: '/settings', label: 'General' },
  { to: '/settings/categories', label: 'Categories' },
  { to: '/settings/tags', label: 'Tags' },
  { to: '/settings/payees', label: 'Payees' },
  { to: '/settings/templates', label: 'Templates' },
  { to: '/settings/data', label: 'Import and export' },
  { to: '/settings/sign-in', label: 'Sign-in' },
];

export const SETTINGS_ICON = Settings;

/** Every destination once, for the command palette ("Go to …"). */
export const PAGE_LINKS: NavLink[] = [
  ...MAIN_NAV.flatMap((item) => item.children ?? [item]).map(({ to, label }) => ({ to, label })),
  ...TRANSACTIONS_LINKS.slice(1),
  ...SETTINGS_LINKS.map(({ to, label }) => ({ to, label: to === '/settings' ? 'Settings' : label })),
];

/** `to` is the current page or a page below it. `/settings` matches itself only, since its sub-pages have links of their own. `/transactions` is also current on the groups and automations pages, its section's other pages. */
export function isPathActive(to: string, pathname: string): boolean {
  if (pathname === to) return true;
  if (to === '/transactions' && isTransactionGroupsPath(pathname)) return true;
  return to !== '/settings' && pathname.startsWith(`${to}/`);
}

export function isPlanningPath(pathname: string): boolean {
  return PLANNING_LINKS.some((link) => isPathActive(link.to, pathname));
}

export function isSettingsPath(pathname: string): boolean {
  return pathname === '/settings' || pathname.startsWith('/settings/');
}

export function isTransactionGroupsPath(pathname: string): boolean {
  return pathname === '/transaction-groups' || pathname.startsWith('/transaction-groups/');
}

/** A page of the Transactions section that the router does not count as the `/transactions` link's own. */
export function isTransactionsSubPath(pathname: string): boolean {
  return (
    isTransactionGroupsPath(pathname) ||
    pathname === '/transactions/automations' ||
    pathname.startsWith('/transactions/automations/')
  );
}
