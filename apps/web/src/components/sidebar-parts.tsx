import { useEffect, useState, type ReactNode } from 'react';
import { SidebarTrigger, useSidebar } from '~/components/ui/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';

/** The desktop sidebar's id, which the header's sidebar button and the resize handle point at. */
export const SIDEBAR_ID = 'app-sidebar';

/**
 * The current page in the sidebar: a pill raised off the recessed frame, as a small card is. It is `sidebar-current`
 * (`base` in light mode, `fill` in dark mode) with a 1px `sidebar-current-edge` (`line` in light mode, `interact` in
 * dark mode) and `shadow-xs`, and it keeps its tone on hover.
 * The edge is an inset ring, so the 3px focus ring still draws outside it in the focus colour. Pass it to every
 * `SidebarMenuButton` and `SidebarMenuSubButton` that takes `isActive`.
 */
export const CURRENT_PILL =
  'data-[active=true]:bg-sidebar-current data-[active=true]:shadow-xs data-[active=true]:inset-ring data-[active=true]:inset-ring-sidebar-current-edge data-[active=true]:hover:bg-sidebar-current';

/**
 * Buttons in the icon rail: 36px squares (44px on touch) instead of shadcn's forced 32px, so they match the rows of
 * the expanded sidebar. The 16px gap pushes the clipped label past the button's edge, so no sliver of it shows. Pass
 * it to every `SidebarMenuButton` the rail shows.
 */
export const RAIL_BUTTON =
  'group-data-[collapsible=icon]:size-9! group-data-[collapsible=icon]:gap-4 group-data-[collapsible=icon]:p-2.5! pointer-coarse:group-data-[collapsible=icon]:size-11! pointer-coarse:group-data-[collapsible=icon]:p-3.5!';

/** Whether the desktop sidebar shows as the icon rail. Phones always get the full tree in the sheet. */
export function useInRail(): boolean {
  const { state, isMobile } = useSidebar();
  return state === 'collapsed' && !isMobile;
}

/** Ghost icon buttons on the recessed sidebar: the default `tint` hover barely shows there (Half Fill Hover Rule). */
export const ICON_BUTTON = 'hover:bg-sidebar-accent/50 data-[state=open]:bg-sidebar-accent/50';

/**
 * A tooltip holding an icon button's name. In the phone sheet, Escape closes the sheet together with the tooltip, so
 * one press is enough; Radix would close only the tooltip, the top layer, and leave the sheet open.
 */
export function SidebarTip({
  label,
  side,
  children,
}: {
  label: string;
  side?: 'top' | 'right';
  children: ReactNode;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} onEscapeKeyDown={() => isMobile && setOpenMobile(false)}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The header's sidebar button. It opens the sheet on phones and collapses the desktop sidebar to the icon rail, and
 * says which with `aria-expanded`. `aria-controls` is set on desktop only, because the closed phone sheet is not in
 * the page. The tooltip names the shortcut: ⌘B on Apple devices, Ctrl+B elsewhere, known only after mount. The name
 * stays shadcn's "Toggle Sidebar".
 */
export function ShellSidebarTrigger() {
  const { open, openMobile, isMobile } = useSidebar();
  const [shortcut, setShortcut] = useState('Ctrl+B');
  useEffect(() => {
    if (/Mac|iPhone|iPad|iPod/.test(navigator.userAgent)) setShortcut('⌘B');
  }, []);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <SidebarTrigger
          aria-expanded={isMobile ? openMobile : open}
          aria-controls={isMobile ? undefined : SIDEBAR_ID}
        />
      </TooltipTrigger>
      <TooltipContent hidden={isMobile}>
        {open ? 'Collapse' : 'Expand'} sidebar ({shortcut})
      </TooltipContent>
    </Tooltip>
  );
}
