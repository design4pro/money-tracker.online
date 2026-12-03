import type { ReactNode } from 'react';
import { useSidebar } from '~/components/ui/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';

/**
 * The current page in the sidebar: a pill raised off the recessed frame, as a small card is. It is `sidebar-current`
 * (`base` in light mode, `fill` in dark mode) with a 1px `sidebar-current-edge` (`line` in light mode, `interact` in
 * dark mode) and `shadow-xs`, and it keeps its tone on hover.
 * The edge is an inset ring, so the 3px focus ring still draws outside it in the focus colour. Pass it to every
 * `SidebarMenuButton` and `SidebarMenuSubButton` that takes `isActive`.
 */
export const CURRENT_PILL =
  'data-[active=true]:bg-sidebar-current data-[active=true]:shadow-xs data-[active=true]:inset-ring data-[active=true]:inset-ring-sidebar-current-edge data-[active=true]:hover:bg-sidebar-current';

/** Ghost icon buttons on the recessed sidebar: the default `tint` hover barely shows there (Half Fill Hover Rule). */
export const ICON_BUTTON = 'hover:bg-sidebar-accent/50 data-[state=open]:bg-sidebar-accent/50';

/**
 * A tooltip holding an icon button's name. In the phone sheet, Escape closes the sheet together with the tooltip, so
 * one press is enough; Radix would close only the tooltip, the top layer, and leave the sheet open.
 */
export function SidebarTip({ label, children }: { label: string; children: ReactNode }) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent onEscapeKeyDown={() => isMobile && setOpenMobile(false)}>{label}</TooltipContent>
    </Tooltip>
  );
}
