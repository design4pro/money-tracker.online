import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState, type CSSProperties } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSidebarResize } from '~/hooks/use-sidebar-resize';
import { SIDEBAR_WIDTH, sidebarWidthCss } from '~/lib/sidebar-width';

/** A manual animation-frame queue: callbacks run only when `flush` is called. */
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
function flush() {
  const pending = [...frames.values()];
  frames = new Map();
  for (const callback of pending) callback(0);
}

let latest: ReturnType<typeof useSidebarResize>;

/** The sidebar wrapper with the handle inside, as the shell renders them; the committed width is React state. */
function Harness({ initial = 320, onCommit }: { initial?: number; onCommit: (px: number) => void }) {
  const [width, setWidth] = useState(initial);
  latest = useSidebarResize({
    width,
    onCommit: (px) => {
      setWidth(px);
      onCommit(px);
    },
  });
  return (
    <div
      data-slot="sidebar-wrapper"
      data-testid="wrapper"
      style={{ '--sidebar-width': sidebarWidthCss(width) } as CSSProperties}
    >
      <div
        ref={latest.handleRef}
        data-testid="handle"
        aria-valuenow={latest.shownWidth}
        onPointerDown={latest.onPointerDown}
      />
    </div>
  );
}

function setup(initial = 320) {
  const onCommit = vi.fn();
  const view = render(<Harness initial={initial} onCommit={onCommit} />);
  const wrapper = screen.getByTestId('wrapper');
  const handle = screen.getByTestId('handle');
  const cssWidth = () => wrapper.style.getPropertyValue('--sidebar-width');
  const down = (clientX: number, init: PointerEventInit = {}) =>
    fireEvent.pointerDown(handle, { button: 0, isPrimary: true, pointerId: 1, clientX, ...init });
  const move = (clientX: number) => fireEvent.pointerMove(window, { clientX, pointerId: 1 });
  const up = (clientX: number) => fireEvent.pointerUp(window, { clientX, pointerId: 1 });
  return { ...view, onCommit, wrapper, handle, cssWidth, down, move, up };
}

beforeEach(() => {
  frames = new Map();
  nextFrame = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  window.innerWidth = 1280;
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

describe('useSidebarResize', () => {
  it('writes the style once per frame, with the latest pointer position', () => {
    const { cssWidth, handle, down, move } = setup();
    down(320);
    const setProperty = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
    move(330);
    move(340);
    move(350);
    expect(setProperty).not.toHaveBeenCalled();
    flush();
    expect(setProperty).toHaveBeenCalledTimes(1);
    expect(cssWidth()).toBe('350px');
    expect(handle).toHaveAttribute('aria-valuenow', '350');
    expect(handle).toHaveAttribute('aria-valuetext', '350 pixels');
    setProperty.mockRestore();
  });

  it('clamps a drag to the minimum and to the viewport maximum', () => {
    const { cssWidth, down, move } = setup();
    down(320);
    move(0);
    flush();
    expect(cssWidth()).toBe('256px');
    move(2000);
    flush();
    expect(cssWidth()).toBe('420px');
  });

  it('marks the wrapper and the body while dragging', () => {
    const { wrapper, down, up } = setup();
    document.body.style.cursor = 'wait';
    down(320);
    expect(wrapper).toHaveAttribute('data-resizing');
    expect(document.body.style.cursor).toBe('col-resize');
    expect(document.body.style.userSelect).toBe('none');
    expect(latest.resizing).toBe(true);
    up(320);
    expect(wrapper).not.toHaveAttribute('data-resizing');
    expect(document.body.style.cursor).toBe('wait');
    expect(document.body.style.userSelect).toBe('');
    expect(latest.resizing).toBe(false);
  });

  it('commits once on pointerup with the clamped width, and the style matches what React renders', () => {
    const { onCommit, cssWidth, down, move, up } = setup();
    down(320);
    move(380.4);
    flush();
    expect(onCommit).not.toHaveBeenCalled();
    up(380.4);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(380);
    expect(cssWidth()).toBe(sidebarWidthCss(380));
  });

  it('commits on lostpointercapture, and stopping twice is harmless', () => {
    const { onCommit, handle, down, move, up } = setup();
    down(320);
    move(300);
    fireEvent(handle, new Event('lostpointercapture', { bubbles: true }));
    up(300);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(300);
  });

  it('does not commit when the width did not change', () => {
    const { onCommit, cssWidth, down, move, up } = setup();
    down(320);
    move(330);
    flush();
    move(320);
    up(320);
    expect(onCommit).not.toHaveBeenCalled();
    expect(cssWidth()).toBe(sidebarWidthCss(320));
  });

  it.each([
    ['pointercancel', () => fireEvent.pointerCancel(window, { pointerId: 1 })],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
  ])('goes back to the start width on %s without committing', (_name, cancel) => {
    const { onCommit, cssWidth, wrapper, down, move, up } = setup();
    down(320);
    move(400);
    flush();
    expect(cssWidth()).toBe('400px');
    cancel();
    expect(cssWidth()).toBe(sidebarWidthCss(320));
    expect(wrapper).not.toHaveAttribute('data-resizing');
    up(400);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('ignores a second pointerdown during a drag', () => {
    const { onCommit, down, move, up } = setup();
    down(320);
    move(340);
    down(500);
    move(350);
    up(350);
    expect(onCommit).toHaveBeenCalledWith(350);
  });

  it.each([
    ['a right-button press', { button: 2 }],
    ['a non-primary pointer', { isPrimary: false }],
  ])('ignores %s', (_name, init) => {
    const { onCommit, wrapper, cssWidth, down, move, up } = setup();
    down(320, init);
    expect(wrapper).not.toHaveAttribute('data-resizing');
    move(400);
    flush();
    up(400);
    expect(cssWidth()).toBe(sidebarWidthCss(320));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('cleans up when unmounted mid-drag', () => {
    const { onCommit, wrapper, cssWidth, down, move, unmount } = setup();
    down(320);
    move(400);
    flush();
    move(410);
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
    expect(cssWidth()).toBe(sidebarWidthCss(320));
    expect(wrapper).not.toHaveAttribute('data-resizing');
    expect(document.body.style.cursor).toBe('');
    expect(document.body.style.userSelect).toBe('');
    fireEvent.pointerMove(window, { clientX: 300 });
    fireEvent.pointerUp(window, { clientX: 300 });
    expect(frames.size).toBe(0);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('resets to 320 and steps with clamping, each a commit', () => {
    const { onCommit, cssWidth } = setup(260);
    act(() => latest.reset());
    expect(onCommit).toHaveBeenLastCalledWith(320);
    expect(cssWidth()).toBe(sidebarWidthCss(320));
    act(() => latest.step(500));
    expect(onCommit).toHaveBeenLastCalledWith(420);
    act(() => latest.step(100));
    expect(onCommit).toHaveBeenLastCalledWith(256);
    onCommit.mockClear();
    act(() => latest.step(250));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('follows the window width for the maximum and the shown width', () => {
    setup(400);
    expect(latest.maxWidth).toBe(420);
    expect(latest.shownWidth).toBe(400);
    act(() => {
      window.innerWidth = 800;
      window.dispatchEvent(new Event('resize'));
    });
    expect(latest.maxWidth).toBe(352);
    expect(latest.shownWidth).toBe(352);
  });

  it('starts a drag from the shown width, so the edge stays under the pointer', () => {
    window.innerWidth = 800;
    const { cssWidth, down, move } = setup(420);
    down(352);
    move(342);
    flush();
    expect(cssWidth()).toBe('342px');
  });

  it('keeps the saved width when a step on a narrow window does not change the shown width', () => {
    window.innerWidth = 800;
    const { onCommit, cssWidth } = setup(420);
    expect(latest.shownWidth).toBe(352);
    act(() => latest.step(latest.shownWidth + SIDEBAR_WIDTH.step));
    act(() => latest.step(latest.maxWidth));
    expect(onCommit).not.toHaveBeenCalled();
    expect(cssWidth()).toBe(sidebarWidthCss(420));
    act(() => {
      window.innerWidth = 1280;
      window.dispatchEvent(new Event('resize'));
    });
    expect(latest.shownWidth).toBe(420);
  });
});
