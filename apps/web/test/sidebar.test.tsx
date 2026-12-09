import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/auth-client', () => ({ authClient: { signOut: vi.fn() } }));

import { AccountAvatar, avatarLetter, avatarTint } from '~/components/account-avatar';
import { AppSidebar } from '~/components/app-sidebar';
import { BottomNav } from '~/components/bottom-nav';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { PageDataError } from '~/components/route-status';
import { GroupTotal } from '~/components/sidebar-accounts';
import { SidebarProvider, useSidebar } from '~/components/ui/sidebar';
import { authClient } from '~/lib/auth-client';
import { DEFAULT_SIDEBAR_STATE, type SidebarState } from '~/lib/sidebar-state';

import type { AccountDto } from '@mt/shared';

const account = (over: Partial<AccountDto>): AccountDto => ({
  id: 'a1',
  name: 'Wallet',
  category: 'cash',
  status: 'active',
  currencyCode: 'PLN',
  initialBalance: '0',
  currentBalance: '0',
  refCurrentBalance: '0',
  creditLimit: '0',
  refCreditLimit: '0',
  excludeFromStats: false,
  ...over,
});

/** Renders `ui` at `path` inside a memory router whose routes all render the same shell. */
async function renderAt(path: string, ui: () => ReactNode) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const paths = [
    '/dashboard',
    '/accounts',
    '/transactions',
    '/budget',
    '/goals',
    '/trackers',
    '/recurring',
    '/analytics',
  ];
  const routes = [
    ...paths.map((p) => createRoute({ getParentRoute: () => root, path: p, component: ui })),
    createRoute({ getParentRoute: () => root, path: '/settings', component: ui }),
    createRoute({ getParentRoute: () => root, path: '/settings/$page', component: ui }),
    createRoute({ getParentRoute: () => root, path: '/login', component: () => <h1>Sign in</h1> }),
  ];
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findAllByRole('navigation');
  return router;
}

function sidebar({
  defaultOpen = true,
  sheetOpen = false,
  ...props
}: {
  defaultOpen?: boolean;
  /** Opens the phone sheet once the phone layout applies. */
  sheetOpen?: boolean;
  email?: string;
  accounts?: AccountDto[];
  baseCurrencyCode?: string | null;
  sidebarState?: SidebarState;
  width?: number;
  onWidthChange?: (px: number) => void;
}) {
  return () => (
    <SidebarProvider defaultOpen={defaultOpen}>
      <AppSidebar email="me@example.com" sidebarState={DEFAULT_SIDEBAR_STATE} {...props} />
      {sheetOpen && <SheetOpener />}
    </SidebarProvider>
  );
}

function SheetOpener() {
  const { isMobile, setOpenMobile } = useSidebar();
  useEffect(() => {
    if (isMobile) setOpenMobile(true);
  }, [isMobile, setOpenMobile]);
  return null;
}

const realMatchMedia = window.matchMedia;

afterEach(() => {
  document.cookie = 'mt_sidebar=; path=/; max-age=0';
  document.cookie = 'sidebar_state=; path=/; max-age=0';
  window.matchMedia = realMatchMedia;
  window.innerWidth = 1024;
});

describe('GroupTotal', () => {
  it('prints an approximate total with a hidden "≈" and an sr-only "approximately"', () => {
    const { container } = render(<GroupTotal total={{ amount: '1234', currency: 'PLN', approx: true }} />);
    // One "≈", hung just left of the total's box (`absolute right-full`), so the figure starts at the box's edge.
    const signs = within(container).getAllByText('≈', { exact: false });
    expect(signs).toHaveLength(1);
    expect(signs[0]).toHaveAttribute('aria-hidden', 'true');
    expect(within(container).getByText('approximately', { exact: false })).toHaveClass('sr-only');
    expect(container).toHaveTextContent(/PLN\s?1,234\.00/);
  });

  it('prints an exact total without "≈"', () => {
    const { container } = render(<GroupTotal total={{ amount: '0.3', currency: 'PLN', approx: false }} />);
    expect(container.textContent).not.toContain('≈');
    expect(container.textContent).not.toContain('approximately');
  });

  it('sets a total quieter than the group name, and shows a negative one in the danger colour', () => {
    const { container, rerender } = render(<GroupTotal total={{ amount: '20.00', currency: 'PLN', approx: false }} />);
    // The name is `text-subtle` at medium weight; the total is a caption at normal weight, like a balance.
    expect(container.firstElementChild).toHaveClass('text-subtle', 'font-normal');
    expect(container.querySelector('[data-slot="money"]')).not.toHaveClass('text-destructive');
    rerender(<GroupTotal total={{ amount: '-500', currency: 'PLN', approx: false }} />);
    expect(container.querySelector('[data-slot="money"]')).toHaveClass('text-destructive');
    expect(container.textContent).toContain('−');
  });

  it('prints nothing without a total', () => {
    const { container } = render(<GroupTotal total={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('AccountAvatar', () => {
  it('shows one upper-case letter, whole, and is hidden from screen readers', () => {
    expect(avatarLetter('  émile')).toBe('É');
    expect(avatarLetter('🐷 jar')).toBe('🐷');
    expect(avatarLetter('')).toBe('?');
    const { container } = render(<AccountAvatar id="a1" name="main" />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container).toHaveTextContent('M');
  });

  it('picks the same tint for the same id', () => {
    expect(avatarTint('abc')).toBe(avatarTint('abc'));
    expect(avatarTint('abc')).toMatch(/^bg-chart-[1-6]\/25$/);
  });
});

describe('AppSidebar', () => {
  it('lists the five main items with Planning closed, and Settings in the user nav', async () => {
    await renderAt('/dashboard', sidebar({ accounts: [] }));
    const main = screen.getByRole('navigation', { name: 'Main' });
    const items = within(main)
      .getAllByRole('listitem')
      .map((item) => item.firstElementChild?.textContent);
    expect(items).toEqual(['Dashboard', 'Accounts', 'Transactions', 'Planning', 'Analytics']);
    const planning = within(main).getByRole('button', { name: 'Planning' });
    expect(planning).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(planning);
    expect(within(main).getByRole('link', { name: 'Goals' })).toBeInTheDocument();
    expect(document.cookie).toContain('planning%3A1');
    const user = screen.getByRole('navigation', { name: 'User' });
    expect(within(user).getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  });

  it('opens Planning by itself on a Planning page and marks the sub-page current', async () => {
    await renderAt('/goals', sidebar({ accounts: [] }));
    const main = screen.getByRole('navigation', { name: 'Main' });
    expect(within(main).getByRole('button', { name: 'Planning' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(main).getByRole('link', { name: 'Goals' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks Settings as the current section on a sub-page', async () => {
    await renderAt('/settings/tags', sidebar({ accounts: [] }));
    const link = within(screen.getByRole('navigation', { name: 'User' })).getByRole('link', { name: 'Settings' });
    expect(link).toHaveAttribute('aria-current', 'true');
    expect(link).toHaveAttribute('data-active', 'true');
  });

  describe('the user menu', () => {
    it('opens from the email in the footer and holds the email and "Sign out"', async () => {
      await renderAt('/dashboard', sidebar({ email: 'ana@example.com', accounts: [] }));
      const user = screen.getByRole('navigation', { name: 'User' });
      expect(within(user).getByRole('link', { name: 'Settings' })).toBeInTheDocument();
      expect(within(user).queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
      expect(within(user).getByRole('button', { name: 'Hide amounts' })).toBeInTheDocument();
      const trigger = within(user).getByRole('button', { name: 'ana@example.com, account menu' });
      expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
      expect(trigger).toHaveAttribute('aria-expanded', 'false');

      await userEvent.click(trigger);
      const menu = screen.getByRole('menu');
      expect(menu).toHaveTextContent('ana@example.com');
      const items = within(menu).getAllByRole('menuitem');
      expect(items.map((item) => item.textContent)).toEqual(['Sign out']);
      expect(items[0]).toHaveAttribute('data-variant', 'destructive');
    });

    it('signs out and goes to the login page', async () => {
      const router = await renderAt('/dashboard', sidebar({ email: 'ana@example.com', accounts: [] }));
      await userEvent.click(screen.getByRole('button', { name: 'ana@example.com, account menu' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
      expect(authClient.signOut).toHaveBeenCalled();
      await screen.findByRole('heading', { name: 'Sign in' });
      expect(router.state.location.pathname).toBe('/login');
    });

    it('is named "Account menu" and holds the width choice and "Sign out" when the session did not load', async () => {
      await renderAt('/dashboard', sidebar({ email: undefined }));
      const user = screen.getByRole('navigation', { name: 'User' });
      const trigger = within(user).getByRole('button', { name: 'Account menu' });
      const visible = trigger.cloneNode(true) as HTMLElement;
      visible.querySelectorAll('.sr-only').forEach((node) => node.remove());
      expect(visible.textContent).toBe('Account');

      await userEvent.click(trigger);
      const menu = screen.getByRole('menu');
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual(['Sign out']);
      expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(3);
      expect(within(menu).getAllByRole('separator')).toHaveLength(1);
    });

    describe('Sidebar width', () => {
      const radios = () => within(screen.getByRole('group', { name: 'Sidebar width' })).getAllByRole('menuitemradio');

      it('offers Narrow, Default and Wide with their widths, and checks the current one', async () => {
        await renderAt('/dashboard', sidebar({ email: 'ana@example.com', accounts: [], width: 320 }));
        await userEvent.click(screen.getByRole('button', { name: 'ana@example.com, account menu' }));
        expect(radios().map((radio) => radio.textContent)).toEqual(['Narrow256 px', 'Default320 px', 'Wide400 px']);
        expect(screen.getByRole('menuitemradio', { name: /Default/ })).toHaveAttribute('aria-checked', 'true');
        expect(screen.getByRole('menuitemradio', { name: /Narrow/ })).toHaveAttribute('aria-checked', 'false');
      });

      it('checks none after a custom width', async () => {
        await renderAt('/dashboard', sidebar({ email: 'ana@example.com', accounts: [], width: 333 }));
        await userEvent.click(screen.getByRole('button', { name: 'ana@example.com, account menu' }));
        for (const radio of radios()) expect(radio).toHaveAttribute('aria-checked', 'false');
      });

      it('saves the picked width', async () => {
        const onWidthChange = vi.fn();
        await renderAt('/dashboard', sidebar({ email: 'ana@example.com', accounts: [], onWidthChange }));
        await userEvent.click(screen.getByRole('button', { name: 'ana@example.com, account menu' }));
        await userEvent.click(screen.getByRole('menuitemradio', { name: /Wide/ }));
        expect(onWidthChange).toHaveBeenCalledWith(400);
      });

      it('expands the icon rail when a width is picked there', async () => {
        const onWidthChange = vi.fn();
        await renderAt(
          '/dashboard',
          sidebar({ defaultOpen: false, email: 'ana@example.com', accounts: [], onWidthChange }),
        );
        expect(document.querySelector('[data-slot="sidebar"]')).toHaveAttribute('data-state', 'collapsed');
        await userEvent.click(screen.getByRole('button', { name: 'ana@example.com, account menu' }));
        await userEvent.click(screen.getByRole('menuitemradio', { name: /Narrow/ }));
        expect(onWidthChange).toHaveBeenCalledWith(256);
        expect(document.querySelector('[data-slot="sidebar"]')).toHaveAttribute('data-state', 'expanded');
      });

      it('is not offered on a phone', async () => {
        window.innerWidth = 375;
        window.matchMedia = (query: string) => ({ ...realMatchMedia(query), matches: true });
        await renderAt('/dashboard', sidebar({ email: 'ana@example.com', accounts: [], sheetOpen: true }));
        await userEvent.click(await screen.findByRole('button', { name: 'ana@example.com, account menu' }));
        expect(screen.getByRole('menu')).toBeInTheDocument();
        expect(screen.queryByRole('menuitemradio')).not.toBeInTheDocument();
        expect(screen.queryByText('Sidebar width')).not.toBeInTheDocument();
      });
    });
  });

  it('leaves the accounts section out when the accounts failed to load', async () => {
    await renderAt('/dashboard', sidebar({}));
    expect(screen.queryByRole('navigation', { name: 'Accounts' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });

  it('invites to add an account when there is none', async () => {
    await renderAt('/dashboard', sidebar({ accounts: [] }));
    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    expect(nav).toHaveTextContent('Your accounts show up here.');
    expect(within(nav).getByRole('link', { name: 'Add an account' })).toHaveAttribute('href', '/accounts?add=true');
    expect(within(nav).getByRole('link', { name: 'Add account' })).toBeInTheDocument();
  });

  it('groups accounts by type with totals, and collapses a group', async () => {
    const accounts = [
      account({ id: 'a1', name: 'Wallet', category: 'cash', currentBalance: '250', refCurrentBalance: '250' }),
      account({ id: 'a2', name: 'Card', category: 'credit-card', currentBalance: '-300', refCurrentBalance: '-300' }),
      account({
        id: 'a3',
        name: 'Euro',
        category: 'cash',
        currencyCode: 'EUR',
        currentBalance: '10',
        refCurrentBalance: '43',
      }),
    ];
    await renderAt('/dashboard', sidebar({ accounts, baseCurrencyCode: 'PLN' }));
    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    const groups = within(nav).getAllByRole('button', { name: /^(Cash|Credit cards)/ });
    expect(groups.map((g) => g.textContent?.replace(/\s/g, ' '))).toEqual([
      expect.stringMatching(/^Cash≈approximately PLN.293\.00$/),
      expect.stringMatching(/^Credit cards−PLN.300\.00$/),
    ]);
    expect(
      within(nav)
        .getAllByRole('link', { name: /Wallet|Euro/ })
        .map((l) => l.textContent),
    ).toEqual([expect.stringContaining('Euro'), expect.stringContaining('Wallet')]);

    await userEvent.click(groups[0]!);
    expect(groups[0]).toHaveAttribute('aria-expanded', 'false');
    expect(within(nav).queryByRole('link', { name: /Wallet/ })).not.toBeInTheDocument();
    expect(document.cookie).toContain('cash%3A0');
  });

  it('shows a hidden type icon right after each group chevron, without changing the group name', async () => {
    const accounts = [
      account({ id: 'a1', name: 'Wallet', category: 'cash', currentBalance: '250', refCurrentBalance: '250' }),
      account({ id: 'a2', name: 'Card', category: 'credit-card', currentBalance: '-3', refCurrentBalance: '-3' }),
    ];
    await renderAt('/dashboard', sidebar({ accounts, baseCurrencyCode: 'PLN' }));
    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    const groups = within(nav).getAllByRole('button', { name: /^(Cash|Credit cards)/ });
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      const [chevron, type] = Array.from(group.querySelectorAll(':scope > svg'));
      expect(chevron).toHaveClass('lucide-chevron-right');
      expect(type).toBeDefined();
      expect(type).toHaveAttribute('aria-hidden', 'true');
      expect(chevron?.nextElementSibling).toBe(type);
    }
    expect(groups[0]).toHaveAccessibleName(/^CashPLN.250\.00$/);
  });

  describe('the Accounts label', () => {
    const threeGroups = () => [
      account({ id: 'a1', name: 'Wallet', category: 'cash', currentBalance: '5' }),
      account({ id: 'a2', name: 'Main', category: 'current-account', currentBalance: '7' }),
      account({ id: 'a3', name: 'Jar', category: 'saving', currentBalance: '0' }),
    ];
    const groupButtons = (nav: HTMLElement) =>
      within(nav).getAllByRole('button', { name: /^(Cash|Current accounts|Savings)/ });

    it('collapses every group with one cookie write, then expands them all', async () => {
      await renderAt('/dashboard', sidebar({ accounts: threeGroups() }));
      const nav = screen.getByRole('navigation', { name: 'Accounts' });
      const toggle = within(nav).getByRole('button', { name: 'Accounts, collapse all groups' });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const controls = toggle.getAttribute('aria-controls');
      expect(controls).toBeTruthy();
      expect(document.getElementById(controls!)).toBeInTheDocument();
      const visible = toggle.cloneNode(true) as HTMLElement;
      visible.querySelectorAll('.sr-only').forEach((node) => node.remove());
      expect(visible.textContent).toBe('Accounts');

      const writes = vi.spyOn(Document.prototype, 'cookie', 'set');
      try {
        await userEvent.click(toggle);
        for (const group of groupButtons(nav)) expect(group).toHaveAttribute('aria-expanded', 'false');
        expect(writes).toHaveBeenCalledTimes(1);
        expect(toggle).toHaveAccessibleName('Accounts, expand all groups');
        expect(toggle).toHaveAttribute('aria-expanded', 'false');

        await userEvent.click(toggle);
        for (const group of groupButtons(nav)) expect(group).toHaveAttribute('aria-expanded', 'true');
        expect(writes).toHaveBeenCalledTimes(2);
        expect(toggle).toHaveAccessibleName('Accounts, collapse all groups');
      } finally {
        writes.mockRestore();
      }
    });

    it('offers to collapse while any group is open', async () => {
      const sidebarState = { ...DEFAULT_SIDEBAR_STATE, closedGroups: ['cash'] };
      await renderAt('/dashboard', sidebar({ accounts: threeGroups(), sidebarState }));
      const nav = screen.getByRole('navigation', { name: 'Accounts' });
      expect(within(nav).getByRole('button', { name: 'Accounts, collapse all groups' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    });

    it('closes only the groups shown while "Hide zero balances" hides a whole group', async () => {
      const sidebarState = { ...DEFAULT_SIDEBAR_STATE, hideZero: true };
      await renderAt('/dashboard', sidebar({ accounts: threeGroups(), sidebarState }));
      const nav = screen.getByRole('navigation', { name: 'Accounts' });
      await userEvent.click(within(nav).getByRole('button', { name: 'Accounts, collapse all groups' }));
      expect(decodeURIComponent(document.cookie)).toContain('cash:0');
      expect(decodeURIComponent(document.cookie)).toContain('current-account:0');
      expect(decodeURIComponent(document.cookie)).not.toContain('saving:0');

      await userEvent.click(within(nav).getByRole('button', { name: 'Show 1 zero-balance account' }));
      expect(within(nav).getByRole('button', { name: /^Savings/ })).toHaveAttribute('aria-expanded', 'true');
    });

    it('stays plain text without groups', async () => {
      await renderAt('/dashboard', sidebar({ accounts: [] }));
      const nav = screen.getByRole('navigation', { name: 'Accounts' });
      expect(within(nav).queryByRole('button', { name: /^Accounts,/ })).not.toBeInTheDocument();
      const label = within(nav).getByText('Accounts');
      expect(label).toHaveAttribute('aria-hidden', 'true');
    });
  });

  it('renders closed groups and hidden zero balances from the saved state', async () => {
    const accounts = [
      account({ id: 'a1', name: 'Wallet', category: 'cash', currentBalance: '5' }),
      account({ id: 'a2', name: 'Jar', category: 'cash', currentBalance: '0' }),
      account({ id: 'a3', name: 'Main', category: 'current-account', currentBalance: '1' }),
    ];
    const sidebarState = { ...DEFAULT_SIDEBAR_STATE, closedGroups: ['current-account'], hideZero: true };
    await renderAt('/dashboard', sidebar({ accounts, baseCurrencyCode: 'PLN', sidebarState }));
    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    expect(within(nav).getByRole('button', { name: /^Current accounts/ })).toHaveAttribute('aria-expanded', 'false');
    expect(within(nav).queryByRole('link', { name: /Jar/ })).not.toBeInTheDocument();

    await userEvent.click(within(nav).getByRole('button', { name: 'Show 1 zero-balance account' }));
    expect(within(nav).getByRole('link', { name: /Jar/ })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /zero-balance/ })).not.toBeInTheDocument();
    // The button is gone, so focus moves to the account it brought back.
    expect(within(nav).getByRole('link', { name: /Jar/ })).toHaveFocus();
  });

  it('moves focus to the list options when the shown account sits in a closed group', async () => {
    const accounts = [
      account({ id: 'a1', name: 'Wallet', category: 'cash', currentBalance: '5' }),
      account({ id: 'a2', name: 'Jar', category: 'saving', currentBalance: '0' }),
    ];
    const sidebarState = { ...DEFAULT_SIDEBAR_STATE, closedGroups: ['saving'], hideZero: true };
    await renderAt('/dashboard', sidebar({ accounts, baseCurrencyCode: 'PLN', sidebarState }));
    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    await userEvent.click(within(nav).getByRole('button', { name: 'Show 1 zero-balance account' }));
    expect(within(nav).getByRole('button', { name: 'Account list options' })).toHaveFocus();
  });

  it('says so when every account has a zero balance and they are hidden', async () => {
    const sidebarState = { ...DEFAULT_SIDEBAR_STATE, hideZero: true };
    await renderAt('/dashboard', sidebar({ accounts: [account({}), account({ id: 'a2' })], sidebarState }));
    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    expect(nav).toHaveTextContent('Every account has a zero balance.');
    expect(within(nav).getByRole('button', { name: 'Show 2 zero-balance accounts' })).toBeInTheDocument();
  });

  it('marks the open account as the current page and Transactions as its section', async () => {
    await renderAt('/transactions?accountId=a1', sidebar({ accounts: [account({})] }));
    const wallet = within(screen.getByRole('navigation', { name: 'Accounts' })).getByRole('link', { name: /Wallet/ });
    expect(wallet).toHaveAttribute('aria-current', 'page');
    expect(wallet).toHaveAttribute('data-active', 'true');
    const transactions = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
      name: 'Transactions',
    });
    expect(transactions).toHaveAttribute('aria-current', 'true');
    expect(transactions).toHaveAttribute('data-active', 'false');
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('keeps Transactions current when the filtered account has no row in the sidebar', async () => {
    await renderAt('/transactions?accountId=a1', sidebar({ accounts: [account({ status: 'archived' })] }));
    const transactions = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
      name: 'Transactions',
    });
    expect(transactions).toHaveAttribute('aria-current', 'page');
    expect(transactions).toHaveAttribute('data-active', 'true');
  });

  it('keeps Transactions current while the account sits in a closed group, and moves the pill as it opens', async () => {
    const sidebarState = { ...DEFAULT_SIDEBAR_STATE, closedGroups: ['cash'] };
    await renderAt('/transactions?accountId=a1', sidebar({ accounts: [account({})], sidebarState }));
    const main = screen.getByRole('navigation', { name: 'Main' });
    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    const transactions = within(main).getByRole('link', { name: 'Transactions' });
    expect(transactions).toHaveAttribute('aria-current', 'page');
    expect(transactions).toHaveAttribute('data-active', 'true');
    expect(nav.querySelector('[data-active="true"]')).toBeNull();
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);

    const group = within(nav).getByRole('button', { name: /^Cash/ });
    await userEvent.click(group);
    const wallet = within(nav).getByRole('link', { name: /Wallet/ });
    expect(wallet).toHaveAttribute('aria-current', 'page');
    expect(wallet).toHaveAttribute('data-active', 'true');
    expect(transactions).toHaveAttribute('aria-current', 'true');
    expect(transactions).toHaveAttribute('data-active', 'false');

    await userEvent.click(group);
    expect(transactions).toHaveAttribute('aria-current', 'page');
    expect(transactions).toHaveAttribute('data-active', 'true');
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('keeps Transactions current while "Hide zero balances" hides the account', async () => {
    const sidebarState = { ...DEFAULT_SIDEBAR_STATE, hideZero: true };
    const accounts = [account({}), account({ id: 'a2', name: 'Main', currentBalance: '5' })];
    await renderAt('/transactions?accountId=a1', sidebar({ accounts, sidebarState }));
    const transactions = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
      name: 'Transactions',
    });
    expect(transactions).toHaveAttribute('aria-current', 'page');
    expect(transactions).toHaveAttribute('data-active', 'true');

    const nav = screen.getByRole('navigation', { name: 'Accounts' });
    await userEvent.click(within(nav).getByRole('button', { name: 'Show 1 zero-balance account' }));
    expect(within(nav).getByRole('link', { name: /Wallet/ })).toHaveAttribute('aria-current', 'page');
    expect(transactions).toHaveAttribute('aria-current', 'true');
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('marks Transactions current without an account filter', async () => {
    await renderAt('/transactions', sidebar({ accounts: [account({})] }));
    const transactions = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
      name: 'Transactions',
    });
    expect(transactions).toHaveAttribute('aria-current', 'page');
    expect(transactions).toHaveAttribute('data-active', 'true');
  });

  it('leaves aria-current off the logo link on the dashboard', async () => {
    await renderAt('/dashboard', sidebar({ accounts: [] }));
    expect(screen.getByRole('link', { name: /money-tracker\.online/ })).not.toHaveAttribute('aria-current');
    const dashboard = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Dashboard' });
    expect(dashboard).toHaveAttribute('aria-current', 'page');
  });

  describe('the icon rail', () => {
    const rail = (props: Parameters<typeof sidebar>[0] = {}) => sidebar({ defaultOpen: false, ...props });

    it('collapses to icons and keeps every name', async () => {
      await renderAt('/dashboard', rail({ email: 'ana@example.com', accounts: [] }));
      expect(document.querySelector('[data-slot="sidebar"]')).toHaveAttribute('data-collapsible', 'icon');
      expect(screen.getByRole('link', { name: /money-tracker\.online/ })).toHaveAttribute('href', '/dashboard');
      expect(screen.getByRole('link', { name: /money-tracker\.online/ }).querySelector('img')).toHaveAttribute(
        'src',
        '/brand/mark-light.svg',
      );
      const main = screen.getByRole('navigation', { name: 'Main' });
      for (const name of ['Dashboard', 'Accounts', 'Transactions', 'Analytics']) {
        expect(within(main).getByRole('link', { name })).toBeInTheDocument();
      }
      const user = screen.getByRole('navigation', { name: 'User' });
      expect(within(user).getByRole('link', { name: 'Settings' })).toBeInTheDocument();
      expect(within(user).getByRole('button', { name: 'ana@example.com, account menu' })).toBeInTheDocument();
      // Settings, Hide amounts, then the account menu, top to bottom and in the Tab order.
      const controls = Array.from(user.querySelectorAll('a, button'));
      expect(controls.map((control) => control.getAttribute('aria-label') ?? control.textContent)).toEqual([
        'Settings',
        'Hide amounts',
        'ana@example.com, account menu',
      ]);
    });

    it('leaves the expanded accounts section out, and shows no group buttons without accounts', async () => {
      await renderAt('/dashboard', rail({ accounts: [] }));
      expect(screen.queryByRole('button', { name: 'Account list options' })).not.toBeInTheDocument();
      expect(screen.queryByText('Your accounts show up here.')).not.toBeInTheDocument();
      const nav = screen.queryByRole('navigation', { name: 'Accounts' });
      expect(nav === null || within(nav).queryAllByRole('button').length === 0).toBe(true);
    });

    const twoGroups = () => [
      account({ id: 'a1', name: 'Wallet', category: 'cash', currentBalance: '250', refCurrentBalance: '250' }),
      account({ id: 'a2', name: 'Main', category: 'current-account', currentBalance: '0', refCurrentBalance: '0' }),
    ];

    it('shows one button per group that opens a popover with its total and accounts', async () => {
      await renderAt('/dashboard', rail({ accounts: twoGroups(), baseCurrencyCode: 'PLN' }));
      const nav = screen.getByRole('navigation', { name: 'Accounts' });
      const buttons = within(nav).getAllByRole('button');
      expect(buttons.map((button) => button.textContent)).toEqual(['Cash', 'Current accounts']);
      const cash = within(nav).getByRole('button', { name: 'Cash' });
      expect(cash).toHaveAttribute('aria-haspopup', 'dialog');
      expect(cash).toHaveAttribute('data-active', 'false');

      await userEvent.click(cash);
      const dialog = screen.getByRole('dialog', { name: 'Cash' });
      expect(dialog).toHaveTextContent(/PLN\s?250\.00.*Wallet.*PLN\s?250\.00/);
      const wallet = within(dialog).getByRole('link', { name: /Wallet/ });
      expect(wallet).toHaveAttribute('href', '/transactions?accountId=a1');
      expect(within(dialog).getByRole('link', { name: 'Manage accounts' })).toHaveAttribute('href', '/accounts');
    });

    it('closes the popover on navigation', async () => {
      await renderAt('/dashboard', rail({ accounts: twoGroups(), baseCurrencyCode: 'PLN' }));
      await userEvent.click(screen.getByRole('button', { name: 'Cash' }));
      await userEvent.click(within(screen.getByRole('dialog', { name: 'Cash' })).getByRole('link', { name: /Wallet/ }));
      expect(screen.queryByRole('dialog', { name: 'Cash' })).not.toBeInTheDocument();
    });

    it('masks the popover amounts while amounts are hidden', async () => {
      await renderAt('/dashboard', () => (
        <HideAmountsProvider initialHidden>
          {sidebar({ defaultOpen: false, accounts: twoGroups(), baseCurrencyCode: 'PLN' })()}
        </HideAmountsProvider>
      ));
      await userEvent.click(screen.getByRole('button', { name: 'Cash' }));
      const dialog = screen.getByRole('dialog', { name: 'Cash' });
      expect(dialog).toHaveTextContent('amount hidden');
      expect(dialog.textContent).not.toMatch(/\d/);
    });

    describe('the line between the pages and the account groups', () => {
      /** Separators inside the scrolling column, so the footer's own line above the user menu is left out. */
      const contentLines = () =>
        document.querySelectorAll('[data-slot="sidebar-content"] [data-slot="sidebar-separator"]');

      it('parts the main items from the group buttons', async () => {
        await renderAt('/dashboard', rail({ accounts: twoGroups(), baseCurrencyCode: 'PLN' }));
        const lines = contentLines();
        expect(lines).toHaveLength(1);
        const main = screen.getByRole('navigation', { name: 'Main' });
        const groups = screen.getByRole('navigation', { name: 'Accounts' });
        expect(main.compareDocumentPosition(lines[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(lines[0]!.compareDocumentPosition(groups) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      });

      it('is left out without accounts', async () => {
        await renderAt('/dashboard', rail({ accounts: [] }));
        expect(contentLines()).toHaveLength(0);
      });

      it('is left out when every group is hidden as zero', async () => {
        const accounts = [account({ id: 'a1', currentBalance: '0', refCurrentBalance: '0' })];
        const sidebarState = { ...DEFAULT_SIDEBAR_STATE, hideZero: true };
        await renderAt('/dashboard', rail({ accounts, baseCurrencyCode: 'PLN', sidebarState }));
        expect(contentLines()).toHaveLength(0);
      });

      it('is not drawn in the expanded sidebar', async () => {
        await renderAt('/dashboard', sidebar({ accounts: twoGroups(), baseCurrencyCode: 'PLN' }));
        expect(contentLines()).toHaveLength(0);
      });
    });

    it('gives a group hidden as zero no button', async () => {
      const sidebarState = { ...DEFAULT_SIDEBAR_STATE, hideZero: true };
      await renderAt('/dashboard', rail({ accounts: twoGroups(), baseCurrencyCode: 'PLN', sidebarState }));
      const nav = screen.getByRole('navigation', { name: 'Accounts' });
      expect(
        within(nav)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Cash']);
    });

    describe('the pill', () => {
      const transactions = () =>
        within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Transactions' });

      it("goes to the account's group button on its Transactions page, with the account current in the popover", async () => {
        await renderAt('/transactions?accountId=a1', rail({ accounts: twoGroups() }));
        const cash = screen.getByRole('button', { name: 'Cash' });
        expect(cash).toHaveAttribute('data-active', 'true');
        expect(cash).toHaveAttribute('aria-current', 'true');
        expect(transactions()).toHaveAttribute('aria-current', 'true');
        expect(transactions()).toHaveAttribute('data-active', 'false');
        expect(document.querySelectorAll('[data-active="true"]')).toHaveLength(1);

        await userEvent.click(cash);
        const wallet = within(screen.getByRole('dialog', { name: 'Cash' })).getByRole('link', { name: /Wallet/ });
        expect(wallet).toHaveAttribute('aria-current', 'page');
        expect(wallet).toHaveAttribute('data-active', 'true');
      });

      it('stays on the group button while the group is closed in the expanded sidebar', async () => {
        const sidebarState = { ...DEFAULT_SIDEBAR_STATE, closedGroups: ['cash'] };
        await renderAt('/transactions?accountId=a1', rail({ accounts: twoGroups(), sidebarState }));
        expect(screen.getByRole('button', { name: 'Cash' })).toHaveAttribute('data-active', 'true');
        expect(transactions()).toHaveAttribute('aria-current', 'true');
        expect(transactions()).toHaveAttribute('data-active', 'false');
      });

      it('stays on Transactions when the account has no group button', async () => {
        const sidebarState = { ...DEFAULT_SIDEBAR_STATE, hideZero: true };
        await renderAt('/transactions?accountId=a2', rail({ accounts: twoGroups(), sidebarState }));
        expect(screen.getByRole('button', { name: 'Cash' })).toHaveAttribute('data-active', 'false');
        expect(transactions()).toHaveAttribute('aria-current', 'page');
        expect(transactions()).toHaveAttribute('data-active', 'true');
      });

      it('goes back to Transactions when expanded with the group closed', async () => {
        const sidebarState = { ...DEFAULT_SIDEBAR_STATE, closedGroups: ['cash'] };
        await renderAt('/transactions?accountId=a1', () => (
          <SidebarProvider defaultOpen={false}>
            <AppSidebar sidebarState={sidebarState} accounts={twoGroups()} />
            <Toggle />
          </SidebarProvider>
        ));
        expect(transactions()).toHaveAttribute('data-active', 'false');
        await userEvent.click(screen.getByTestId('toggle'));
        expect(transactions()).toHaveAttribute('aria-current', 'page');
        expect(transactions()).toHaveAttribute('data-active', 'true');
      });
    });

    it('opens Planning as a menu of its pages', async () => {
      await renderAt('/dashboard', rail({ accounts: [] }));
      const main = screen.getByRole('navigation', { name: 'Main' });
      const planning = within(main).getByRole('button', { name: 'Planning' });
      expect(planning).toHaveAttribute('aria-haspopup', 'menu');
      expect(planning).toHaveAttribute('data-active', 'false');
      await userEvent.click(planning);
      const menu = screen.getByRole('menu', { name: 'Planning' });
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual(['Budget', 'Goals', 'Trackers', 'Recurring']);
    });

    it('puts the pill on Planning and marks the open page in its menu', async () => {
      await renderAt('/goals', rail({ accounts: [] }));
      const planning = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', {
        name: 'Planning',
      });
      expect(planning).toHaveAttribute('data-active', 'true');
      expect(planning).toHaveAttribute('aria-current', 'true');
      await userEvent.click(planning);
      expect(screen.getByRole('menuitem', { name: 'Goals' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('menuitem', { name: 'Budget' })).not.toHaveAttribute('aria-current');
    });

    it('keeps Planning open across a collapse and an expand', async () => {
      const sidebarState = { ...DEFAULT_SIDEBAR_STATE, planningOpen: true };
      await renderAt('/dashboard', () => (
        <SidebarProvider>
          <AppSidebar sidebarState={sidebarState} accounts={[]} />
          <Toggle />
        </SidebarProvider>
      ));
      const main = screen.getByRole('navigation', { name: 'Main' });
      await userEvent.click(within(main).getByRole('button', { name: 'Planning' }));
      expect(within(main).getByRole('button', { name: 'Planning' })).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(screen.getByTestId('toggle'));
      expect(within(main).getByRole('button', { name: 'Planning' })).toHaveAttribute('aria-haspopup', 'menu');
      await userEvent.click(screen.getByTestId('toggle'));
      expect(within(main).getByRole('button', { name: 'Planning' })).toHaveAttribute('aria-expanded', 'false');
    });
  });
});

/** Toggles the desktop sidebar; hidden, so it stays out of role queries. */
function Toggle() {
  const { toggleSidebar } = useSidebar();
  return <button type="button" hidden data-testid="toggle" onClick={toggleSidebar} />;
}

describe('PageDataError', () => {
  it('says what failed, offers "Try again" and links to the dashboard', async () => {
    await renderAt('/analytics', () => (
      <nav aria-label="Main">
        <PageDataError what="Analytics" />
      </nav>
    ));
    expect(screen.getByRole('alert')).toHaveAccessibleName('This page didn’t load');
    expect(screen.getByText('Analytics could not be loaded. Try again in a moment.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toHaveAttribute('href', '/dashboard');
  });

  it('reloads the page data when "Try again" is pressed', async () => {
    const router = await renderAt('/analytics', () => (
      <nav aria-label="Main">
        <PageDataError what="Analytics" />
      </nav>
    ));
    const invalidate = vi.spyOn(router, 'invalidate');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('leaves out the dashboard link on the dashboard itself', async () => {
    await renderAt('/dashboard', () => (
      <nav aria-label="Main">
        <PageDataError what="The dashboard" />
      </nav>
    ));
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Go to the dashboard' })).not.toBeInTheDocument();
  });
});

describe('BottomNav', () => {
  it('shows the five main items and keeps Planning current on Goals', async () => {
    await renderAt('/goals', () => <BottomNav />);
    const nav = screen.getByRole('navigation', { name: 'Quick links' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.textContent?.slice(0, link.textContent.length / 2))).toEqual([
      'Dashboard',
      'Accounts',
      'Transactions',
      'Planning',
      'Analytics',
    ]);
    const planning = within(nav).getByRole('link', { name: 'Planning' });
    expect(planning).toHaveAttribute('href', '/budget');
    expect(planning).toHaveAttribute('aria-current', 'true');
    expect(planning).toHaveClass('text-brand');
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).not.toHaveClass('text-brand');
  });
});
