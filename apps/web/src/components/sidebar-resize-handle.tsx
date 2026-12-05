import type { KeyboardEvent } from 'react';
import { SIDEBAR_ID } from '~/components/sidebar-parts';
import { useSidebar } from '~/components/ui/sidebar';
import { useSidebarResize } from '~/hooks/use-sidebar-resize';
import { SIDEBAR_WIDTH } from '~/lib/sidebar-width';

/**
 * The desktop sidebar's right edge, which the user drags to resize it: an 8px hit area over the frame gap between the
 * sidebar and the page panel, with a 2px line in its middle. The line is invisible at rest, `line-control` on hover
 * (after 150ms, so it does not flash as the pointer passes), `brand` while dragging, and 3px in the focus colour on
 * keyboard focus, the same as every focus ring, on a target that cannot hold an outline.
 *
 * It is a focusable `separator` (APG Window Splitter): Left/Right move 16px, Home/End go to the limits, Enter
 * collapses the sidebar to the icon rail after moving focus to the header's sidebar button, since the handle is gone
 * in the rail. A double-click resets the width. Not rendered in the rail or on phones; the user menu's "Sidebar
 * width" is the single-pointer alternative (WCAG 2.5.7).
 */
export function SidebarResizeHandle(props: { width: number; onWidthChange: (px: number) => void }) {
  const { state, isMobile } = useSidebar();
  // Unmounting the handle cancels a drag in progress, as when Ctrl+B collapses the sidebar mid-drag.
  if (state === 'collapsed' || isMobile) return null;
  return <Handle {...props} />;
}

function Handle({ width, onWidthChange }: { width: number; onWidthChange: (px: number) => void }) {
  const { setOpen } = useSidebar();
  const { handleRef, maxWidth, shownWidth, resizing, onPointerDown, reset, step } = useSidebarResize({
    width,
    onCommit: onWidthChange,
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = {
      ArrowLeft: shownWidth - SIDEBAR_WIDTH.step,
      ArrowRight: shownWidth + SIDEBAR_WIDTH.step,
      Home: SIDEBAR_WIDTH.min,
      End: maxWidth,
    }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      step(to);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      document.querySelector<HTMLElement>('[data-sidebar="trigger"]')?.focus();
      setOpen(false);
    }
  };

  return (
    <div
      ref={handleRef}
      role="separator"
      aria-orientation="vertical"
      aria-controls={SIDEBAR_ID}
      aria-label="Sidebar width"
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={maxWidth}
      aria-valuenow={shownWidth}
      aria-valuetext={`${shownWidth} pixels`}
      tabIndex={0}
      data-resizing={resizing ? '' : undefined}
      onPointerDown={onPointerDown}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      className="absolute inset-y-0 right-0 z-20 w-2 cursor-col-resize touch-none outline-hidden after:absolute after:inset-y-0 after:left-0.75 after:w-0.5 after:transition-colors hover:after:bg-line-control hover:after:delay-150 focus-visible:after:left-0.5 focus-visible:after:w-0.75 focus-visible:after:bg-sidebar-ring data-resizing:after:bg-brand! data-resizing:after:delay-0"
    />
  );
}
