import {
  ArrowLeftRight,
  CalendarRange,
  ChartColumn,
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
  { to: '/recurring', label: 'Recurring', icon: Repeat },
];

/** The sidebar's main navigation and the bottom bar, in that order. */
export const MAIN_NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/budget', label: 'Planning', icon: CalendarRange, children: PLANNING_LINKS },
  { to: '/analytics', label: 'Analytics', icon: ChartColumn },
];

/** The Settings sub-pages, as the section nav names them. */
export const SETTINGS_LINKS: NavLink[] = [
  { to: '/settings', label: 'General' },
  { to: '/settings/categories', label: 'Categories' },
  { to: '/settings/tags', label: 'Tags' },
  { to: '/settings/payees', label: 'Payees' },
  { to: '/settings/data', label: 'Import and export' },
  { to: '/settings/sign-in', label: 'Sign-in' },
];

export const SETTINGS_ICON = Settings;

/** Every destination once, for the command palette ("Go to …"). */
export const PAGE_LINKS: NavLink[] = [
  ...MAIN_NAV.flatMap((item) => item.children ?? [item]).map(({ to, label }) => ({ to, label })),
  ...SETTINGS_LINKS.map(({ to, label }) => ({ to, label: to === '/settings' ? 'Settings' : label })),
];

/** `to` is the current page or a page below it. `/settings` matches itself only, since its sub-pages have links of their own. */
export function isPathActive(to: string, pathname: string): boolean {
  if (pathname === to) return true;
  return to !== '/settings' && pathname.startsWith(`${to}/`);
}

export function isPlanningPath(pathname: string): boolean {
  return PLANNING_LINKS.some((link) => isPathActive(link.to, pathname));
}

export function isSettingsPath(pathname: string): boolean {
  return pathname === '/settings' || pathname.startsWith('/settings/');
}
