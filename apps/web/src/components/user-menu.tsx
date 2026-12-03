import { useRouter } from '@tanstack/react-router';
import { ChevronUp, LogOut, UserRound } from 'lucide-react';
import { avatarLetter } from '~/components/account-avatar';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '~/components/ui/sidebar';
import { authClient } from '~/lib/auth-client';
import { cn } from '~/lib/utils';

/**
 * The signed-in user in the sidebar footer: a row with the avatar, the email and a chevron that opens a menu above
 * itself, holding the full email and "Sign out". Its name starts with the visible email: "ana@example.com, account
 * menu". Without a session (a shell error) the row says "Account" and the menu holds only "Sign out". The name is an
 * `aria-label` built from the visible text, because a visually hidden span would be read as a block, with a space
 * before the comma.
 */
export function UserMenu({ email, className }: { email?: string; className?: string }) {
  const router = useRouter();
  const signOut = async () => {
    await authClient.signOut();
    await router.invalidate();
    await router.navigate({ to: '/login' });
  };

  return (
    <SidebarMenu className={cn('min-w-0 flex-1', className)}>
      <SidebarMenuItem>
        {/* Not modal, as in `RowActions`: a modal menu would hide the rest of the page while its links stay focusable. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              aria-label={email ? `${email}, account menu` : 'Account menu'}
              className="data-[state=open]:bg-sidebar-accent/50 data-[state=open]:hover:bg-sidebar-accent/50"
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
                  <span className="min-w-0 flex-1 truncate text-default" title={email}>
                    {email}
                  </span>
                </>
              ) : (
                <>
                  <UserRound aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">Account</span>
                </>
              )}
              <ChevronUp aria-hidden="true" className="ml-auto text-subtle" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            sideOffset={4}
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
          >
            {email && (
              <>
                <DropdownMenuLabel className="font-normal wrap-anywhere text-subtle">{email}</DropdownMenuLabel>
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
