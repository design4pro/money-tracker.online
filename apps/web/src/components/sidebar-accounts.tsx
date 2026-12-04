import { Link, useRouterState } from '@tanstack/react-router';
import { ChevronRight, ChevronsUpDown, Ellipsis, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { AccountAvatar } from '~/components/account-avatar';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { CURRENT_PILL, ICON_BUTTON, RAIL_BUTTON, SidebarTip } from '~/components/sidebar-parts';
import { Button } from '~/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { Separator } from '~/components/ui/separator';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '~/components/ui/sidebar';
import { ACCOUNT_GROUP_ICONS } from '~/lib/account-group-icons';
import type { AccountGroup, GroupTotal as Total } from '~/lib/account-groups';
import { cn } from '~/lib/utils';

import type { AccountDto } from '@mt/shared';

/**
 * The "Accounts" button's visible word and the endings of its name for each thing a click does. The name is an
 * `aria-label` built from the same word, so it always starts with the visible text (WCAG 2.5.3); a visually hidden
 * span would be read as a block, with a space before the comma.
 */
const ACCOUNTS_LABEL = 'Accounts';
const TOGGLE_ALL_ENDING = { collapse: ', collapse all groups', expand: ', expand all groups' } as const;

/**
 * Account rows and group rows take one of two shapes. The width of the list (the `accounts` container) picks the
 * shape, never the amounts:
 *
 * - Below 22rem (the 256px and default 320px sidebar, the phone sheet, the rail popover): two lines, the name and
 *   then the balance under it. 44px tall: a 20px name and an 18px caption.
 * - From 22rem (a sidebar of about 384px or wider): one line, with the balance in an 11rem box on the right (11.5rem
 *   for a group total, which may start with "≈"). 36px tall, 44px on touch. At 22rem an account's name keeps 124px
 *   and a group's name 96px.
 *
 * In both shapes the balance's box is as wide whether amounts show or are hidden, so Hide amounts moves nothing. Each
 * box holds 12 digits with sign and code at 12px (`fit`): 24 characters × 0.6em × 12px is 172.8px, within 11rem
 * (176px), and a group total keeps 1em more for "≈ ". The narrowest two-line box (a group total in the 256px
 * sidebar) is 180px.
 */
const ROW_HEIGHT =
  'h-11 py-[3px] @min-[22rem]/accounts:h-9 @min-[22rem]/accounts:py-2 @min-[22rem]/accounts:pointer-coarse:h-11';

/** An account's balance: under the name, or in the row's last column from 22rem. */
const AMOUNT_PLACE = 'col-start-[-2] row-start-2 @min-[22rem]/accounts:row-start-1';

/**
 * A group's total, in full through `Money`, in its fixed box (see `ROW_HEIGHT`). On one line the box is the row's
 * last column. On two lines it ends at the row's end and starts where `className` puts it: in the sidebar under the
 * type icon, 4px in, so it starts where the account names and balances below start; in the rail popover under the
 * name.
 *
 * The total reads as a caption of the group's name: `text-subtle` at normal weight, like an account's balance; a
 * negative one is red through `Money`. A converted total starts with "≈" (screen readers hear "approximately"). On
 * one line the "≈" sits in the box, which keeps 1em for it, before the right-aligned figure; on two lines it hangs just
 * left of the box, so the figure starts at the box's left edge. Either way the figure keeps the edge it is aligned to
 * when "≈" goes: while amounts are hidden the "≈" goes too, so the total is only the masked `Money`, and nothing moves.
 */
export function GroupTotal({ total, className }: { total: Total | null; className?: string }) {
  const hidden = useAmountsHidden();
  if (!total) return null;
  const approx = total.approx && !hidden;
  return (
    <span
      className={cn(
        'col-end-[-1] row-start-2 @min-[22rem]/accounts:col-start-[-2] @min-[22rem]/accounts:row-start-1',
        '@container relative min-w-0 text-left text-caption font-normal whitespace-nowrap text-subtle tabular-nums @min-[22rem]/accounts:text-right',
        // On one line "≈" and its space take part of the box; they are narrower than 1em.
        '[--total-fit:100cqi] @min-[22rem]/accounts:[--total-fit:calc(100cqi_-_1em)]',
        className,
      )}
    >
      {approx && (
        <>
          <span
            aria-hidden="true"
            className="absolute right-full pr-1 @min-[22rem]/accounts:static @min-[22rem]/accounts:pr-0"
          >
            ≈<span className="hidden @min-[22rem]/accounts:inline">&nbsp;</span>
          </span>
          <span className="sr-only">approximately </span>
        </>
      )}
      <Money amount={total.amount} currency={total.currency} fit={approx ? 'var(--total-fit)' : '100cqi'} />
    </span>
  );
}

/**
 * A group's accounts: one row each with the avatar, the name and the balance, linking to the account's
 * transactions. The current account's row carries the pill. The list's width sets the row's shape (see
 * `ROW_HEIGHT`).
 */
export function AccountRows({
  accounts,
  currentAccountId,
}: {
  accounts: AccountDto[];
  currentAccountId: string | undefined;
}) {
  return (
    <SidebarMenu>
      {accounts.map((account) => (
        <SidebarMenuItem key={account.id}>
          <SidebarMenuButton
            asChild
            isActive={account.id === currentAccountId}
            className={cn(CURRENT_PILL, ROW_HEIGHT)}
          >
            <Link
              to="/transactions"
              search={{ accountId: account.id }}
              data-account-id={account.id}
              className="grid grid-cols-[1.25rem_minmax(0,1fr)] content-center items-center gap-x-2 gap-y-0 @min-[22rem]/accounts:grid-cols-[1.25rem_minmax(0,1fr)_11rem]"
            >
              <AccountAvatar id={account.id} name={account.name} />
              <span className="min-w-0 truncate" title={account.name}>
                {account.name}
              </span>
              {/* A div, because the menu button truncates its last span; the balance shrinks to fit instead. */}
              <div
                className={cn(
                  AMOUNT_PLACE,
                  '@container min-w-0 text-caption font-normal text-subtle @min-[22rem]/accounts:text-right',
                )}
              >
                <Money amount={account.currentBalance} currency={account.currencyCode} fit="100cqi" />
              </div>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

/**
 * The grid of a group's row: the chevron (in the sidebar), the type icon and the name on the first line, and the
 * total on the second line (see `GroupTotal`), or on the same line from 22rem (see `ROW_HEIGHT`).
 */
const GROUP_ROW = 'grid content-center items-center gap-x-2 gap-y-0';

/** One account type: a trigger row with the type's icon, name and total, then the accounts while open. */
function AccountGroupItem({
  group,
  open,
  onOpenChange,
  currentAccountId,
}: {
  group: AccountGroup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentAccountId: string | undefined;
}) {
  const TypeIcon = ACCOUNT_GROUP_ICONS[group.key];
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="group/collapsible">
      <SidebarGroup className="p-0">
        <SidebarGroupLabel
          asChild
          className={cn(
            GROUP_ROW,
            ROW_HEIGHT,
            'w-full grid-cols-[1rem_1rem_minmax(0,1fr)] px-2 text-caption font-medium text-subtle hover:bg-sidebar-accent/50 focus-visible:ring-[3px] @min-[22rem]/accounts:grid-cols-[1rem_1rem_minmax(0,1fr)_11.5rem]',
          )}
        >
          <CollapsibleTrigger>
            <ChevronRight
              aria-hidden="true"
              className="text-subtle motion-safe:transition-transform group-data-[state=open]/collapsible:rotate-90"
            />
            <TypeIcon aria-hidden="true" className="text-subtle" />
            <span className="min-w-0 truncate text-left" title={group.label}>
              {group.label}
            </span>
            {/* On two lines the total starts under the type icon, 4px in, where the account names start. */}
            <GroupTotal total={group.total} className="col-start-2 pl-1 @min-[22rem]/accounts:pl-0" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>
            <AccountRows accounts={group.accounts} currentAccountId={currentAccountId} />
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

/**
 * Active accounts grouped by type, each group with its total in the base currency. `AppSidebar` owns the closed
 * groups and "Hide zero balances" (saved in the sidebar cookie, so the server renders the same state), because the
 * main nav needs them to know whether the current account's row is on screen.
 *
 * The "Accounts" label is a button while any group is shown: it closes every shown group while any of them is open,
 * and opens them all otherwise, with one cookie write.
 *
 * "Show N zero-balance accounts" disappears once pressed, so focus moves on: to the first account it brought back,
 * or, when that one sits in a closed group, to "Account list options", where the setting lives.
 */
export function AccountsSection({
  accounts,
  groups,
  hiddenCount,
  closedGroups,
  onClosedGroupsChange,
  hideZero,
  onHideZeroChange,
}: {
  accounts: AccountDto[];
  /** The groups from `groupAccounts`, with rows hidden as zero already left out. */
  groups: AccountGroup[];
  hiddenCount: number;
  closedGroups: string[];
  onClosedGroupsChange: (next: string[]) => void;
  hideZero: boolean;
  onHideZeroChange: (next: boolean) => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  const optionsRef = useRef<HTMLButtonElement>(null);
  // The accounts listed before "Show N zero-balance accounts" was pressed; null when there is no focus to move.
  const shownBefore = useRef<Set<string> | null>(null);
  const currentAccountId = useRouterState({
    select: (state) =>
      state.location.pathname === '/transactions'
        ? (state.location.search as { accountId?: string }).accountId
        : undefined,
  });

  const anyActive = accounts.some((account) => account.status === 'active');
  const listId = useId();
  const anyOpen = groups.some((group) => !closedGroups.includes(group.key));
  const toggleAll = () => {
    if (anyOpen) {
      const shown = groups.map((group) => group.key).filter((key) => !closedGroups.includes(key));
      onClosedGroupsChange([...closedGroups, ...shown]);
    } else {
      onClosedGroupsChange([]);
    }
  };

  const showZero = () => {
    const links = navRef.current?.querySelectorAll<HTMLElement>('[data-account-id]') ?? [];
    shownBefore.current = new Set(Array.from(links, (link) => link.dataset.accountId ?? ''));
    onHideZeroChange(false);
  };
  useEffect(() => {
    const before = shownBefore.current;
    if (hideZero || !before) return;
    shownBefore.current = null;
    const links = navRef.current?.querySelectorAll<HTMLElement>('[data-account-id]') ?? [];
    const revealed = Array.from(links).find((link) => !before.has(link.dataset.accountId ?? ''));
    (revealed ?? optionsRef.current)?.focus();
  }, [hideZero]);
  const changeGroup = (key: string, open: boolean) => {
    onClosedGroupsChange(open ? closedGroups.filter((k) => k !== key) : [...closedGroups, key]);
  };

  const showHidden = hiddenCount > 0 && (
    <Button
      variant="ghost"
      size="sm"
      className="w-full justify-start px-2 text-caption font-normal text-subtle hover:bg-sidebar-accent/50"
      onClick={showZero}
    >
      Show {hiddenCount} zero-balance {hiddenCount === 1 ? 'account' : 'accounts'}
    </Button>
  );

  return (
    <SidebarGroup>
      <nav ref={navRef} aria-label="Accounts">
        <div className="flex h-8 items-center gap-1 pointer-coarse:h-11">
          {/* The nav's own label names the landmark; a heading here would duplicate the page's "Accounts" heading.
              As a button it hugs its text, so its hover fill never looks like a nav row. */}
          {groups.length > 0 ? (
            <>
              <SidebarGroupLabel
                asChild
                className="w-auto gap-1.5 text-xs font-medium tracking-wider text-subtle uppercase hover:bg-sidebar-accent/50 hover:text-default pointer-coarse:h-11 [&>svg]:size-3.5"
              >
                <button
                  type="button"
                  aria-label={`${ACCOUNTS_LABEL}${anyOpen ? TOGGLE_ALL_ENDING.collapse : TOGGLE_ALL_ENDING.expand}`}
                  aria-expanded={anyOpen}
                  aria-controls={listId}
                  onClick={toggleAll}
                >
                  <span>{ACCOUNTS_LABEL}</span>
                  <ChevronsUpDown aria-hidden="true" />
                </button>
              </SidebarGroupLabel>
              <span className="flex-1" />
            </>
          ) : (
            <SidebarGroupLabel
              aria-hidden="true"
              className="flex-1 text-xs font-medium tracking-wider text-subtle uppercase"
            >
              Accounts
            </SidebarGroupLabel>
          )}
          <DropdownMenu>
            <SidebarTip label="Account list options">
              <DropdownMenuTrigger asChild>
                <Button
                  ref={optionsRef}
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Account list options"
                  className={ICON_BUTTON}
                >
                  <Ellipsis aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
            </SidebarTip>
            <DropdownMenuContent align="end">
              <DropdownMenuCheckboxItem
                checked={hideZero}
                onCheckedChange={(checked) => onHideZeroChange(checked === true)}
              >
                Hide zero balances
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/accounts">Manage accounts</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <SidebarTip label="Add account">
            <Button asChild variant="ghost" size="icon-sm" className={ICON_BUTTON}>
              <Link to="/accounts" search={{ add: true }} aria-label="Add account">
                <Plus aria-hidden="true" />
              </Link>
            </Button>
          </SidebarTip>
        </div>
        <SidebarGroupContent id={listId} className="@container/accounts mt-2 flex flex-col gap-2">
          {!anyActive ? (
            <p className="px-2 text-caption text-subtle">
              Your accounts show up here.{' '}
              <Link to="/accounts" search={{ add: true }} className="text-link underline underline-offset-4">
                Add an account
              </Link>
            </p>
          ) : (
            <>
              {groups.length === 0 && (
                <p className="px-2 text-caption text-subtle">Every account has a zero balance.</p>
              )}
              {groups.map((group) => (
                <AccountGroupItem
                  key={group.key}
                  group={group}
                  open={!closedGroups.includes(group.key)}
                  onOpenChange={(open) => changeGroup(group.key, open)}
                  currentAccountId={currentAccountId}
                />
              ))}
              {showHidden}
            </>
          )}
        </SidebarGroupContent>
      </nav>
    </SidebarGroup>
  );
}

/** The elements Tab stops at inside `root`, in page order. */
function tabStops(root: HTMLElement | Document) {
  const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]';
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(
    (element) => element.tabIndex >= 0 && element.getClientRects().length > 0,
  );
}

/**
 * One account group in the icon rail: its type icon as a button that opens a popover on its right with the group's
 * name, total and accounts, then "Manage accounts". A click popover rather than a hover card, so keyboard and touch
 * reach it (WCAG 2.1.1, 1.4.13). On `bg-sidebar` the rows, hover and pill keep the sidebar's tokens; balances go
 * through `Money`, so Hide amounts masks them. The popover closes on any navigation.
 *
 * While the filtered account belongs to the group, the button carries the pill and `aria-current="true"`, since the
 * account's own row is not on screen; inside the popover that row is the current page.
 *
 * In the Tab order the popover sits right after its button. Radix would wrap Tab around inside it, so here Tab on its
 * last item closes it and moves to the next stop after the button (the next group, or Settings). Shift+Tab on its
 * first item, or on the popover itself (where focus starts), closes it and goes back to the button.
 */
function AccountGroupRailItem({
  group,
  currentAccountId,
}: {
  group: AccountGroup;
  currentAccountId: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const href = useRouterState({ select: (state) => state.location.href });
  useEffect(() => setOpen(false), [href]);
  const titleId = useId();
  const TypeIcon = ACCOUNT_GROUP_ICONS[group.key];
  const current = currentAccountId !== undefined && group.accounts.some((account) => account.id === currentAccountId);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Capture phase, so it runs before Radix's own Tab handling on the same element.
  const leaveOnTab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const popover = event.currentTarget;
    const inside = tabStops(popover);
    // -1 while the popover itself has focus, as it does when it opens (Radix does not put first focus on a link).
    const at = inside.indexOf(document.activeElement as HTMLElement);
    const leaving = event.shiftKey ? at <= 0 : at === inside.length - 1 || inside.length === 0;
    if (!leaving) return;
    event.preventDefault();
    event.stopPropagation();
    // Closed with focus inside, Radix returns focus to the button.
    if (event.shiftKey || !triggerRef.current) return setOpen(false);
    const page = tabStops(document);
    const next = page.slice(page.indexOf(triggerRef.current) + 1).find((element) => !popover.contains(element));
    // Focus leaving the popover closes it, and Radix then leaves focus where it went.
    if (next) next.focus();
    else setOpen(false);
  };
  return (
    <SidebarMenuItem>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild ref={triggerRef}>
          <SidebarMenuButton
            tooltip={group.label}
            isActive={current}
            aria-current={current ? 'true' : undefined}
            className={cn(
              RAIL_BUTTON,
              'data-[state=open]:bg-sidebar-accent/50 data-[state=open]:hover:bg-sidebar-accent/50',
              CURRENT_PILL,
            )}
          >
            <TypeIcon aria-hidden="true" className={cn(current && 'text-brand')} />
            <span>{group.label}</span>
          </SidebarMenuButton>
        </PopoverTrigger>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={8}
          aria-labelledby={titleId}
          onKeyDownCapture={leaveOnTab}
          className="@container/accounts flex max-h-(--radix-popover-content-available-height) w-80 flex-col gap-1 overflow-y-auto bg-sidebar p-2 text-sidebar-foreground"
        >
          <div
            className={cn(
              GROUP_ROW,
              ROW_HEIGHT,
              'shrink-0 grid-cols-[1rem_minmax(0,1fr)] px-2 text-caption font-medium text-subtle @min-[22rem]/accounts:grid-cols-[1rem_minmax(0,1fr)_11.5rem]',
            )}
          >
            <TypeIcon aria-hidden="true" className="size-4 shrink-0" />
            <span id={titleId} className="min-w-0 truncate" title={group.label}>
              {group.label}
            </span>
            <GroupTotal total={group.total} className="col-start-[-2]" />
          </div>
          <AccountRows accounts={group.accounts} currentAccountId={currentAccountId} />
          <Separator className="my-1" />
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="w-full justify-start px-2 text-caption font-normal text-subtle hover:bg-sidebar-accent/50 pointer-coarse:h-11"
          >
            <Link to="/accounts">Manage accounts</Link>
          </Button>
        </PopoverContent>
      </Popover>
    </SidebarMenuItem>
  );
}

/**
 * The accounts in the icon rail: one button per shown group (a group hidden whole by "Hide zero balances" gets
 * none), each opening its popover of balances. A group closed in the expanded sidebar still has its button.
 */
export function AccountsRail({ groups }: { groups: AccountGroup[] }) {
  const currentAccountId = useRouterState({
    select: (state) =>
      state.location.pathname === '/transactions'
        ? (state.location.search as { accountId?: string }).accountId
        : undefined,
  });
  if (groups.length === 0) return null;
  return (
    <SidebarGroup className="px-0 pt-0">
      <nav aria-label="Accounts">
        <SidebarMenu className="items-center">
          {groups.map((group) => (
            <AccountGroupRailItem key={group.key} group={group} currentAccountId={currentAccountId} />
          ))}
        </SidebarMenu>
      </nav>
    </SidebarGroup>
  );
}
