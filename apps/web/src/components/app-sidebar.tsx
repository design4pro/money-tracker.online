import { createLink, Link, useRouter, useRouterState } from '@tanstack/react-router';
import { ChevronRight, LogOut } from 'lucide-react';
import { useEffect, useState, type ComponentProps } from 'react';
import { avatarLetter } from '~/components/account-avatar';
import { Logo } from '~/components/logo';
import { AccountsSection } from '~/components/sidebar-accounts';
import { CURRENT_PILL, SidebarTip } from '~/components/sidebar-parts';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { Button } from '~/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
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
import { groupAccounts, shownAccountIds } from '~/lib/account-groups';
import { authClient } from '~/lib/auth-client';
import {
  isPathActive,
  isPlanningPath,
  isSettingsPath,
  MAIN_NAV,
  SETTINGS_ICON as SettingsIcon,
  type NavItem,
} from '~/lib/navigation';
import { updateSidebarCookie, type SidebarState } from '~/lib/sidebar-state';
import { cn } from '~/lib/utils';

import type { AccountDto } from '@mt/shared';

/**
 * Planning: a section without a page of its own. It opens by itself on Budget, Goals and Recurring; a choice the
 * user makes is remembered. While closed on one of those pages it carries the current pill; while open, the
 * current sub-item does, and Planning keeps only its brand icon.
 */
function PlanningItem({ item, pathname, initialOpen }: { item: NavItem; pathname: string; initialOpen: boolean }) {
  const onPlanningPage = isPlanningPath(pathname);
  const [open, setOpen] = useState(initialOpen || onPlanningPage);
  useEffect(() => {
    if (onPlanningPage) setOpen(true);
  }, [onPlanningPage]);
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
 * Primary navigation: five items, Planning holding Budget, Goals and Recurring. The router sets `aria-current` on
 * the open page; `isActive` raises its row as a pill and turns its icon brand orange, as in the bottom navigation.
 *
 * On Transactions filtered to an account whose row is on screen (`shownAccountIds`), the account row is the current
 * page. Transactions is then its section, as Planning is for Goals: `aria-current="true"`, a brand icon and no pill.
 * When the row is not on screen (closed group, hidden as zero, archived), Transactions keeps the pill.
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
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <nav aria-label="Main">
          <SidebarMenu>
            {MAIN_NAV.map((item) => {
              if (item.children) {
                return <PlanningItem key={item.label} item={item} pathname={pathname} initialOpen={planningOpen} />;
              }
              const section = onAccount && item.to === '/transactions';
              return (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    asChild
                    isActive={!section && isPathActive(item.to, pathname)}
                    className={cn(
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
                      aria-current={section ? 'true' : undefined}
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

/** Settings, then the signed-in user with a "Sign out" button, or only "Sign out" when the session did not load. */
function UserNav({ email }: { email?: string }) {
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const inSettings = isSettingsPath(pathname);
  const signOut = async () => {
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: '/login' });
  };
  return (
    <nav aria-label="User">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            asChild
            isActive={inSettings}
            className={cn('data-[active=true]:[&>svg]:text-brand', CURRENT_PILL)}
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
      {email ? (
        <div className="mt-1 flex h-9 items-center gap-2 px-2 pointer-coarse:h-11">
          <Avatar aria-hidden="true" className="size-5">
            <AvatarFallback className="bg-fill text-xs font-medium text-default">{avatarLetter(email)}</AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1 truncate text-sm text-subtle" title={email}>
            {email}
          </span>
          <SidebarTip label="Sign out">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Sign out"
              className="ml-auto hover:bg-sidebar-accent/50"
              onClick={signOut}
            >
              <LogOut aria-hidden="true" />
            </Button>
          </SidebarTip>
        </div>
      ) : (
        // Without the session there is no email to show beside the icon, so the button says what it does.
        <SidebarMenu className="mt-1">
          <SidebarMenuItem>
            <SidebarMenuButton onClick={signOut}>
              <LogOut aria-hidden="true" />
              Sign out
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      )}
    </nav>
  );
}

/** A router link that never sets `aria-current`: the logo leads to the dashboard but is not its navigation item. */
const LogoLink = createLink((props: ComponentProps<'a'>) => <a {...props} aria-current={undefined} />);

/**
 * The app's sidebar: a sheet on narrow screens, an inset column from 768px. Without `accounts` (they failed to load)
 * the accounts section is left out rather than shown as empty.
 */
export function AppSidebar({
  email,
  accounts,
  baseCurrencyCode = null,
  sidebarState,
}: {
  email?: string;
  accounts?: AccountDto[];
  baseCurrencyCode?: string | null;
  sidebarState: SidebarState;
}) {
  // Any navigation closes the opened sheet, including one that only changes the search (another account).
  const href = useRouterState({ select: (state) => state.location.href });
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [href, setOpenMobile]);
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
  const grouped = accounts ? groupAccounts({ accounts, baseCurrencyCode, hideZero }) : undefined;
  const shownIds = grouped ? shownAccountIds(grouped.groups, closedGroups) : undefined;

  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        {/* The same 3px focus ring as the sidebar rows, instead of the browser's outline. */}
        <LogoLink
          to="/dashboard"
          className="flex h-9 items-center rounded-md px-2 ring-sidebar-ring outline-hidden focus-visible:ring-[3px] pointer-coarse:h-11"
        >
          {/* The mark's ring starts 3px inside the lockup; pulled back, it lines up with the row icons at 24px. */}
          <Logo className="-ml-0.75" />
        </LogoLink>
      </SidebarHeader>
      <SidebarContent>
        <MainNav planningOpen={sidebarState.planningOpen} shownAccountIds={shownIds} />
        {accounts && grouped && (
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
      {/* The separator's own `w-full` would push it 8px past the right padding; `w-auto` keeps both insets equal. */}
      <SidebarSeparator className="data-[orientation=horizontal]:w-auto" />
      <SidebarFooter>
        <UserNav email={email} />
      </SidebarFooter>
    </Sidebar>
  );
}
