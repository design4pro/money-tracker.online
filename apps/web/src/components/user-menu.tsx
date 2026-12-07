import { useRouter } from '@tanstack/react-router';
import { ChevronUp, LogOut, UserRound } from 'lucide-react';
import { useId } from 'react';
import { avatarLetter } from '~/components/account-avatar';
import { RAIL_BUTTON, useInRail } from '~/components/sidebar-parts';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '~/components/ui/sidebar';
import { authClient } from '~/lib/auth-client';
import { presetFor, SIDEBAR_WIDTH, SIDEBAR_WIDTH_PRESETS } from '~/lib/sidebar-width';
import { cn } from '~/lib/utils';

/**
 * The signed-in user in the sidebar footer: a row with the avatar, the email and a chevron that opens a menu above
 * itself, holding the full email, "Sidebar width" and "Sign out". Its name starts with the visible email:
 * "ana@example.com, account menu". Without a session (a shell error) the row says "Account" and the menu leaves the
 * email out. The name is an `aria-label` built from the visible text, because a visually hidden span would be read
 * as a block, with a space before the comma.
 *
 * "Sidebar width" (desktop only) sets Narrow, Default or Wide without dragging the sidebar's edge (WCAG 2.5.7). After
 * a custom drag no choice is checked. Picking one in the icon rail also expands the sidebar, so the result shows.
 *
 * In the icon rail the row shows only the avatar, with the email as its tooltip; the email stays in the button as
 * visually hidden text, and the menu opens on the right.
 */
export function UserMenu({
  email,
  width = SIDEBAR_WIDTH.default,
  onWidthChange = () => {},
  className,
}: {
  email?: string;
  width?: number;
  onWidthChange?: (px: number) => void;
  className?: string;
}) {
  const router = useRouter();
  const { isMobile, open, setOpen } = useSidebar();
  const widthLabelId = useId();
  const inRail = useInRail();
  const signOut = async () => {
    await authClient.signOut();
    await router.invalidate({ sync: false });
    await router.navigate({ to: '/login' });
  };

  return (
    <SidebarMenu
      className={cn(
        'min-w-0 flex-1 group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:items-center',
        className,
      )}
    >
      <SidebarMenuItem>
        {/* Not modal, as in `RowActions`: a modal menu would hide the rest of the page while its links stay focusable. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              aria-label={email ? `${email}, account menu` : 'Account menu'}
              tooltip={isMobile ? undefined : (email ?? 'Account')}
              className={cn(
                'data-[state=open]:bg-sidebar-accent/50 data-[state=open]:hover:bg-sidebar-accent/50',
                RAIL_BUTTON,
                // The 20px avatar fills a 36px rail button with 8px padding.
                email && 'group-data-[collapsible=icon]:p-2! pointer-coarse:group-data-[collapsible=icon]:p-3!',
              )}
            >
              {email ? (
                <>
                  {/*
                    The letter is drawn by CSS from `data-letter`, not written as text: as text it would count as
                    visible text missing from the name (WCAG 2.5.3, Label in Name).
                  */}
                  <Avatar aria-hidden="true" className="size-5">
                    <AvatarFallback
                      data-letter={avatarLetter(email)}
                      className="bg-fill text-xs font-medium text-default before:content-[attr(data-letter)]"
                    />
                  </Avatar>
                  <span
                    className="min-w-0 flex-1 truncate text-default group-data-[collapsible=icon]:sr-only"
                    title={email}
                  >
                    {email}
                  </span>
                </>
              ) : (
                <>
                  <UserRound aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate group-data-[collapsible=icon]:sr-only">Account</span>
                </>
              )}
              <ChevronUp aria-hidden="true" className="ml-auto text-subtle group-data-[collapsible=icon]:hidden" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={inRail ? 'right' : 'top'}
            align={inRail ? 'end' : 'start'}
            // 8px from the rail button, as the rail's other menus and popovers.
            sideOffset={inRail ? 8 : 4}
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
          >
            {email && (
              <>
                <DropdownMenuLabel className="font-normal wrap-anywhere text-subtle">{email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
              </>
            )}
            {!isMobile && (
              <>
                <DropdownMenuLabel id={widthLabelId} inset>
                  Sidebar width
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  aria-labelledby={widthLabelId}
                  value={presetFor(width)}
                  onValueChange={(value) => {
                    onWidthChange(Number.parseInt(value, 10));
                    if (!open) setOpen(true);
                  }}
                >
                  {SIDEBAR_WIDTH_PRESETS.map((preset) => (
                    <DropdownMenuRadioItem
                      key={preset.width}
                      value={String(preset.width)}
                      className="pointer-coarse:min-h-11"
                    >
                      {preset.label}
                      <span className="ml-auto text-xs text-subtle tabular-nums">{preset.width} px</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem variant="destructive" className="pointer-coarse:min-h-11" onSelect={signOut}>
              <LogOut aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
