import { createLink, Link, useRouterState } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { HideAmountsButton } from '~/components/hide-amounts';
import { Logo, LogoMark } from '~/components/logo';
import { AccountsRail, AccountsSection } from '~/components/sidebar-accounts';
import { CURRENT_PILL, RAIL_BUTTON, SIDEBAR_ID, useInRail } from '~/components/sidebar-parts';
import { SidebarResizeHandle } from '~/components/sidebar-resize-handle';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
  useSidebar,
} from '~/components/ui/sidebar';
import { UserMenu } from '~/components/user-menu';
import { groupAccounts, shownAccountIds } from '~/lib/account-groups';
import {
  isPathActive,
  isPlanningPath,
  isTransactionGroupsPath,
  isSettingsPath,
  MAIN_NAV,
  SETTINGS_ICON as SettingsIcon,
  type NavItem,
} from '~/lib/navigation';
import { updateSidebarCookie, type SidebarState } from '~/lib/sidebar-state';
import { SIDEBAR_WIDTH } from '~/lib/sidebar-width';
import { cn } from '~/lib/utils';

import type { AccountDto } from '@mt/shared';

/**
 * Planning: a section without a page of its own. It opens by itself on Budget, Goals and Recurring; a choice the
 * user makes is remembered. While closed on one of those pages it carries the current pill; while open, the
 * current sub-item does, and Planning keeps only its brand icon.
 *
 * In the icon rail it is a menu of its pages instead (`PlanningRailItem`). The same component stays mounted, so the
 * section's open state survives a collapse and an expand.
 */
function PlanningItem({ item, pathname, initialOpen }: { item: NavItem; pathname: string; initialOpen: boolean }) {
  const onPlanningPage = isPlanningPath(pathname);
  const [open, setOpen] = useState(initialOpen || onPlanningPage);
  useEffect(() => {
    if (onPlanningPage) setOpen(true);
  }, [onPlanningPage]);
  const inRail = useInRail();
  if (inRail) return <PlanningRailItem item={item} pathname={pathname} />;
  const Icon = item.icon;

  return (
    <Collapsible
      asChild
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        updateSidebarCookie({ planningOpen: next });
      }}
      className="group/collapsible"
    >
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton
            isActive={onPlanningPage && !open}
            aria-current={onPlanningPage ? 'true' : undefined}
            className={cn(
              'data-[state=open]:hover:bg-sidebar-accent/50',
              CURRENT_PILL,
              onPlanningPage && 'font-medium',
            )}
          >
            <Icon aria-hidden="true" className={cn(onPlanningPage && 'text-brand')} />
            <span>{item.label}</span>
            <ChevronRight
              aria-hidden="true"
              className="ml-auto text-subtle motion-safe:transition-transform group-data-[state=open]/collapsible:rotate-90"
            />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {item.children?.map((child) => (
              <SidebarMenuSubItem key={child.to}>
                <SidebarMenuSubButton
                  asChild
                  isActive={isPathActive(child.to, pathname)}
                  className={cn('h-9 data-[active=true]:font-medium pointer-coarse:h-11', CURRENT_PILL)}
                >
                  <Link to={child.to}>
                    <span>{child.label}</span>
                  </Link>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

/**
 * Planning in the icon rail: a button that opens a menu of Budget, Goals and Recurring on its right, rather than a
 * link to Budget, which would hide the other two. On a Planning page the button carries the pill and
 * `aria-current="true"`; in the menu the open page has `aria-current="page"`, medium weight and a brand icon, but no
 * fill, because in a menu fill means the keyboard highlight.
 */
function PlanningRailItem({ item, pathname }: { item: NavItem; pathname: string }) {
  const onPlanningPage = isPlanningPath(pathname);
  const Icon = item.icon;
  return (
    <SidebarMenuItem>
      {/* Not modal, as the user menu: a modal menu would hide the rest of the page while its links stay focusable. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton
            tooltip={item.label}
            isActive={onPlanningPage}
            aria-current={onPlanningPage ? 'true' : undefined}
            className={cn(
              RAIL_BUTTON,
              'data-[state=open]:bg-sidebar-accent/50 data-[state=open]:hover:bg-sidebar-accent/50',
              CURRENT_PILL,
            )}
          >
            <Icon aria-hidden="true" className={cn(onPlanningPage && 'text-brand')} />
            <span>{item.label}</span>
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" sideOffset={8} className="min-w-44">
          <DropdownMenuLabel className="text-subtle">{item.label}</DropdownMenuLabel>
          {item.children?.map((child) => {
            const current = isPathActive(child.to, pathname);
            return (
              <DropdownMenuItem
                key={child.to}
                asChild
                className={cn('pointer-coarse:min-h-11', current && 'font-medium')}
              >
                <Link to={child.to}>
                  <child.icon aria-hidden="true" className={cn(current && 'text-brand')} />
                  {child.label}
                </Link>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

/** The rail's groups drop their side padding and centre their buttons in the 50px column. */
const RAIL_GROUP = 'group-data-[collapsible=icon]:px-0';
/**
 * The rail's scroll area. shadcn clips it (`overflow-hidden`), which would cut off the last account groups on a short
 * window; it scrolls instead, without a scrollbar, which would take width from the 50px column and pull the icons off
 * centre.
 */
const RAIL_CONTENT =
  'group-data-[collapsible=icon]:overflow-y-auto group-data-[collapsible=icon]:[scrollbar-width:none]';
/** Horizontal sidebar separators: shadcn's own `w-full` would push them 8px past the right padding. */
const SEPARATOR = 'data-[orientation=horizontal]:w-auto';
const RAIL_MENU = 'group-data-[collapsible=icon]:items-center';

/**
 * Primary navigation: five items, Planning holding Budget, Goals and Recurring. The router sets `aria-current` on
 * the open page; `isActive` raises its row as a pill and turns its icon brand orange, as in the bottom navigation.
 *
 * On Transactions filtered to an account whose row is on screen (`shownAccountIds`), the account row is the current
 * page. Transactions is then its section, as Planning is for Goals: `aria-current="true"`, a brand icon and no pill.
 * When the row is not on screen (closed group, hidden as zero, archived), Transactions keeps the pill. In the icon
 * rail the account's group button stands in for its row, so `AppSidebar` counts every account of a shown group.
 */
export function MainNav({
  planningOpen = false,
  shownAccountIds = [],
}: {
  planningOpen?: boolean;
  /** The accounts whose row is on screen. */
  shownAccountIds?: string[];
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const accountId = useRouterState({
    select: (state) =>
      state.location.pathname === '/transactions'
        ? (state.location.search as { accountId?: string }).accountId
        : undefined,
  });
  const onAccount = accountId !== undefined && shownAccountIds.includes(accountId);
  // shadcn shows the tooltips only in the rail, where the labels are clipped; they stay in the tree on desktop, so a
  // toggle keeps the focused link. Phones get none: a tooltip layer would take the first Escape in the sheet.
  const { isMobile } = useSidebar();
  return (
    // In the rail it has no bottom padding, so the line above the account groups sits 8px from both, as the footer's.
    <SidebarGroup className={cn(RAIL_GROUP, 'group-data-[collapsible=icon]:pb-0')}>
      <SidebarGroupContent>
        <nav aria-label="Main">
          <SidebarMenu className={RAIL_MENU}>
            {MAIN_NAV.map((item) => {
              if (item.children) {
                return <PlanningItem key={item.label} item={item} pathname={pathname} initialOpen={planningOpen} />;
              }
              const section = onAccount && item.to === '/transactions';
              return (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    asChild
                    tooltip={isMobile ? undefined : item.label}
                    isActive={!section && isPathActive(item.to, pathname)}
                    className={cn(
                      RAIL_BUTTON,
                      'data-[active=true]:[&>svg]:text-brand',
                      CURRENT_PILL,
                      section && 'font-medium [&>svg]:text-brand',
                    )}
                  >
                    {/* With `exact`, the router no longer sees the filtered page as this link's own, so it keeps
                        `aria-current="true"` instead of setting "page". */}
                    <Link
                      to={item.to}
                      activeOptions={section ? { exact: true } : undefined}
                      aria-current={
                        section || (item.to === '/transactions' && isTransactionGroupsPath(pathname))
                          ? 'true'
                          : undefined
                      }
                    >
                      <item.icon aria-hidden="true" />
                      {item.label}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </nav>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/**
 * Settings, then a row with the user menu and the Hide amounts button. In the icon rail they stack: Settings, Hide
 * amounts, then the user menu at the bottom, in that order in the DOM too, so the Tab order follows what shows.
 */
function UserNav({
  email,
  width,
  onWidthChange,
}: {
  email?: string;
  width: number;
  onWidthChange: (px: number) => void;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const inSettings = isSettingsPath(pathname);
  const inRail = useInRail();
  const { isMobile } = useSidebar();
  // Keyed, so React moves the two elements rather than remounting them.
  const menu = <UserMenu key="menu" email={email} width={width} onWidthChange={onWidthChange} />;
  const hide = <HideAmountsButton key="hide" />;
  return (
    <nav aria-label="User">
      <SidebarMenu className={RAIL_MENU}>
        <SidebarMenuItem>
          <SidebarMenuButton
            asChild
            tooltip={isMobile ? undefined : 'Settings'}
            isActive={inSettings}
            className={cn(RAIL_BUTTON, 'data-[active=true]:[&>svg]:text-brand', CURRENT_PILL)}
          >
            {/* "page" on Settings itself, "true" (current section) on its sub-pages. */}
            <Link
              to="/settings"
              activeOptions={{ exact: true }}
              aria-current={inSettings && pathname !== '/settings' ? 'true' : undefined}
            >
              <SettingsIcon aria-hidden="true" />
              Settings
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <div className="mt-1 flex items-center gap-1 group-data-[collapsible=icon]:flex-col">
        {inRail ? [hide, menu] : [menu, hide]}
      </div>
    </nav>
  );
}

/**
 * A toggle between the expanded sidebar and the rail can take focus from the sidebar: it removes or hides parts (an
 * account row, say, then Ctrl+B) and moves the user menu. A moved part gets focus back; for a removed or hidden one,
 * focus goes to the header's sidebar button instead of falling to <body>. Focus elsewhere, or none, stays where it
 * is.
 */
function useRailFocusRescue(inRail: boolean) {
  // The sidebar element that last took focus; null once focus moves to an element outside the sidebar.
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      const inside = target instanceof HTMLElement && document.getElementById(SIDEBAR_ID)?.contains(target);
      focused.current = inside ? target : null;
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);
  const wasInRail = useRef(inRail);
  useEffect(() => {
    const toggled = inRail !== wasInRail.current;
    wasInRail.current = inRail;
    const element = focused.current;
    if (!toggled || !element) return;
    const active = document.activeElement;
    if (active && active !== element && active !== document.body) return;
    const shown = element.isConnected && element.getClientRects().length > 0;
    (shown ? element : document.querySelector<HTMLElement>('[data-sidebar="trigger"]'))?.focus();
  }, [inRail]);
}

/** A router link that never sets `aria-current`: the logo leads to the dashboard but is not its navigation item. */
const LogoLink = createLink((props: ComponentProps<'a'>) => <a {...props} aria-current={undefined} />);

/**
 * The app's sidebar: a sheet on narrow screens, an inset column from 768px that collapses to a 64px icon rail
 * (Ctrl/Cmd+B or the header's sidebar button) and whose right edge resizes it. Without `accounts` (they failed to
 * load) the accounts section is left out rather than shown as empty.
 *
 * The rail swaps a few parts for their rail form (the logo mark, Planning's menu, a button per account group, the
 * stacked footer). The swap reads the open state from the cookie and `isMobile`, which starts `false`
 * on the server and on the first client render, so both render the same HTML. The lifted state (closed groups,
 * "Hide zero balances", Planning) lives above the swapped parts and survives a toggle.
 */
export function AppSidebar({
  email,
  accounts,
  baseCurrencyCode = null,
  includeCreditLimit = false,
  sidebarState,
  width = SIDEBAR_WIDTH.default,
  onWidthChange = () => {},
}: {
  email?: string;
  accounts?: AccountDto[];
  baseCurrencyCode?: string | null;
  /** Balances and totals are the accounts' own funds: less their credit limits. */
  includeCreditLimit?: boolean;
  sidebarState: SidebarState;
  /** The saved desktop width in pixels. */
  width?: number;
  /** Saves a new desktop width; the resize handle and the user menu call it. */
  onWidthChange?: (px: number) => void;
}) {
  // Any navigation closes the opened sheet, including one that only changes the search (another account).
  const href = useRouterState({ select: (state) => state.location.href });
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [href, setOpenMobile]);
  const inRail = useInRail();
  useRailFocusRescue(inRail);
  // The main nav and the accounts section both need these, to agree on whether the current account's row shows.
  const [closedGroups, setClosedGroups] = useState(sidebarState.closedGroups);
  const [hideZero, setHideZero] = useState(sidebarState.hideZero);
  const changeClosedGroups = (next: string[]) => {
    setClosedGroups(next);
    updateSidebarCookie({ closedGroups: next });
  };
  const changeHideZero = (next: boolean) => {
    setHideZero(next);
    updateSidebarCookie({ hideZero: next });
  };
  // Active accounts only, so an archived account has no row to mark current.
  const grouped = accounts ? groupAccounts({ accounts, baseCurrencyCode, hideZero, includeCreditLimit }) : undefined;
  // In the rail every shown group has a button, closed or not, so its accounts count as on screen there.
  const shownIds = grouped ? shownAccountIds(grouped.groups, inRail ? [] : closedGroups) : undefined;

  return (
    <Sidebar variant="inset" collapsible="icon" id={SIDEBAR_ID}>
      <SidebarHeader className={cn(RAIL_GROUP, RAIL_MENU)}>
        {/* The same 3px focus ring as the sidebar rows, instead of the browser's outline. In the rail it is a square
            like the rail buttons: 36px, or 44px on touch. */}
        <LogoLink
          to="/dashboard"
          className="flex h-9 items-center rounded-md px-2 ring-sidebar-ring outline-hidden focus-visible:ring-[3px] pointer-coarse:h-11 group-data-[collapsible=icon]:w-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:pointer-coarse:w-11"
        >
          {/* The mark's ring starts 3px inside the lockup; pulled back, it lines up with the row icons at 24px.
              In the rail the mark alone sits centred in the column. */}
          {inRail ? <LogoMark /> : <Logo className="-ml-0.75" />}
        </LogoLink>
      </SidebarHeader>
      <SidebarContent className={RAIL_CONTENT}>
        <MainNav planningOpen={sidebarState.planningOpen} shownAccountIds={shownIds} />
        {/* In the rail a line parts the pages from the account groups, whose icons have no label to tell them apart. */}
        {inRail && grouped && grouped.groups.length > 0 && (
          <>
            <SidebarSeparator className={SEPARATOR} />
            <AccountsRail groups={grouped.groups} />
          </>
        )}
        {!inRail && accounts && grouped && (
          <AccountsSection
            accounts={accounts}
            groups={grouped.groups}
            hiddenCount={grouped.hiddenCount}
            closedGroups={closedGroups}
            onClosedGroupsChange={changeClosedGroups}
            hideZero={hideZero}
            onHideZeroChange={changeHideZero}
          />
        )}
      </SidebarContent>
      <SidebarSeparator className={SEPARATOR} />
      <SidebarFooter className={RAIL_GROUP}>
        <UserNav email={email} width={width} onWidthChange={onWidthChange} />
      </SidebarFooter>
      <SidebarResizeHandle width={width} onWidthChange={onWidthChange} />
    </Sidebar>
  );
}
