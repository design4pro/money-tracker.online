import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShellSidebarTrigger, SIDEBAR_ID } from '~/components/sidebar-parts';
import { SidebarResizeHandle } from '~/components/sidebar-resize-handle';
import { Sidebar, SidebarProvider } from '~/components/ui/sidebar';

/** The shell in small: the provider, the sidebar with its handle, and the header's sidebar button. */
function Shell({
  initial = 320,
  defaultOpen = true,
  onWidthChange,
}: {
  initial?: number;
  defaultOpen?: boolean;
  onWidthChange: (px: number) => void;
}) {
  const [width, setWidth] = useState(initial);
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <Sidebar variant="inset" collapsible="icon" id={SIDEBAR_ID}>
        <SidebarResizeHandle
          width={width}
          onWidthChange={(px) => {
            setWidth(px);
            onWidthChange(px);
          }}
        />
      </Sidebar>
      <header>
        <ShellSidebarTrigger />
      </header>
    </SidebarProvider>
  );
}

function setup(props: { initial?: number; defaultOpen?: boolean } = {}) {
  const onWidthChange = vi.fn();
  render(<Shell {...props} onWidthChange={onWidthChange} />);
  return { onWidthChange };
}

const realMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = realMatchMedia;
  window.innerWidth = 1024;
  document.cookie = 'sidebar_state=; path=/; max-age=0';
});

describe('SidebarResizeHandle', () => {
  it('is a focusable vertical separator named "Sidebar width" with its range and value', () => {
    window.innerWidth = 1280;
    setup();
    const separator = screen.getByRole('separator', { name: 'Sidebar width' });
    expect(separator).toHaveAttribute('aria-orientation', 'vertical');
    expect(separator).toHaveAttribute('tabindex', '0');
    expect(separator).toHaveAttribute('aria-controls', SIDEBAR_ID);
    expect(document.getElementById(SIDEBAR_ID)).not.toBeNull();
    expect(separator).toHaveAttribute('aria-valuemin', '256');
    expect(separator).toHaveAttribute('aria-valuemax', '420');
    expect(separator).toHaveAttribute('aria-valuenow', '320');
    expect(separator).toHaveAttribute('aria-valuetext', '320 pixels');
  });

  it('moves 16px per arrow key, and Home and End go to the limits', async () => {
    window.innerWidth = 1280;
    const { onWidthChange } = setup();
    const separator = screen.getByRole('separator', { name: 'Sidebar width' });
    separator.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onWidthChange).toHaveBeenLastCalledWith(336);
    expect(separator).toHaveAttribute('aria-valuenow', '336');
    await userEvent.keyboard('{Home}');
    expect(onWidthChange).toHaveBeenLastCalledWith(256);
    onWidthChange.mockClear();
    await userEvent.keyboard('{ArrowLeft}');
    expect(onWidthChange).not.toHaveBeenCalled();
    expect(separator).toHaveAttribute('aria-valuenow', '256');
    await userEvent.keyboard('{End}');
    expect(onWidthChange).toHaveBeenLastCalledWith(420);
  });

  it('collapses to the icon rail on Enter and leaves focus on the sidebar button', async () => {
    setup();
    screen.getByRole('separator', { name: 'Sidebar width' }).focus();
    await userEvent.keyboard('{Enter}');
    const trigger = screen.getByRole('button', { name: 'Toggle Sidebar' });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('[data-slot="sidebar"]')).toHaveAttribute('data-state', 'collapsed');
    expect(screen.queryByRole('separator', { name: 'Sidebar width' })).toBeNull();
  });

  it('resets to 320 on double-click', () => {
    const { onWidthChange } = setup({ initial: 260 });
    fireEvent.doubleClick(screen.getByRole('separator', { name: 'Sidebar width' }));
    expect(onWidthChange).toHaveBeenCalledWith(320);
  });

  it('is not rendered while collapsed', () => {
    setup({ defaultOpen: false });
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('is not rendered on a phone', async () => {
    window.innerWidth = 375;
    window.matchMedia = (query: string) => ({ ...realMatchMedia(query), matches: true });
    await act(async () => {
      setup();
    });
    expect(screen.queryByRole('separator')).toBeNull();
  });
});

describe('ShellSidebarTrigger', () => {
  it('says whether the desktop sidebar is expanded and which element it controls', async () => {
    setup();
    const trigger = screen.getByRole('button', { name: 'Toggle Sidebar' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', SIDEBAR_ID);
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('leaves aria-controls off on a phone, where the closed sheet is not in the page', async () => {
    window.innerWidth = 375;
    window.matchMedia = (query: string) => ({ ...realMatchMedia(query), matches: true });
    await act(async () => {
      setup();
    });
    const trigger = screen.getByRole('button', { name: 'Toggle Sidebar' });
    expect(trigger).not.toHaveAttribute('aria-controls');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});
