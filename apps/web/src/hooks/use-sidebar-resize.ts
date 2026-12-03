import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { clampWidth, SIDEBAR_WIDTH, sidebarWidthCss, viewportMaxWidth } from '~/lib/sidebar-width';

/** One drag in progress. Everything it changed outside React is restored from here. */
interface Drag {
  wrapper: HTMLElement;
  handle: HTMLElement;
  pointerId: number;
  startX: number;
  startWidth: number;
  /** The wrapper's `--sidebar-width` before the drag, which React rendered. */
  startCss: string;
  max: number;
  /** The width the last frame wrote. */
  current: number;
  latestX: number;
  frame: number;
  cursor: string;
  userSelect: string;
  controller: AbortController;
}

function writeAria(handle: HTMLElement, px: number) {
  handle.setAttribute('aria-valuenow', String(px));
  handle.setAttribute('aria-valuetext', `${px} pixels`);
}

/**
 * Drag-to-resize for the desktop sidebar. During a drag it writes `--sidebar-width` on the sidebar wrapper directly,
 * at most once per animation frame, and `data-resizing` so the shell turns its width transitions off; React state
 * changes only when the drag starts and ends. On release it writes the same value React will render
 * (`sidebarWidthCss`) and commits the width; Escape, `pointercancel` or an unmount put the start width back and
 * commit nothing. `step` and `reset` serve the keyboard and the double-click, and commit only when the shown width
 * changes.
 */
export function useSidebarResize({ width, onCommit }: { width: number; onCommit: (px: number) => void }): {
  handleRef: RefObject<HTMLDivElement | null>;
  maxWidth: number;
  shownWidth: number;
  resizing: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  reset: () => void;
  step: (to: number) => void;
} {
  const handleRef = useRef<HTMLDivElement | null>(null);
  // 420 on the server and on the first client render, so hydration matches; the real limit comes after mount.
  const [maxWidth, setMaxWidth] = useState<number>(SIDEBAR_WIDTH.max);
  const [resizing, setResizing] = useState(false);
  const drag = useRef<Drag | null>(null);
  const shownWidth = Math.min(width, maxWidth);
  const latest = useRef({ shownWidth, maxWidth, onCommit });
  latest.current = { shownWidth, maxWidth, onCommit };

  useEffect(() => {
    const update = () => setMaxWidth(viewportMaxWidth(window.innerWidth));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const stop = useCallback((commit: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    current.controller.abort();
    cancelAnimationFrame(current.frame);
    current.wrapper.removeAttribute('data-resizing');
    document.body.style.cursor = current.cursor;
    document.body.style.userSelect = current.userSelect;
    if (current.handle.hasPointerCapture?.(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
    setResizing(false);
    const px = clampWidth(current.startWidth + current.latestX - current.startX, current.max);
    if (commit && px !== current.startWidth) {
      current.wrapper.style.setProperty('--sidebar-width', sidebarWidthCss(px));
      writeAria(current.handle, px);
      latest.current.onCommit(px);
    } else {
      current.wrapper.style.setProperty('--sidebar-width', current.startCss);
      writeAria(current.handle, current.startWidth);
    }
  }, []);

  // An unmount mid-drag (Ctrl+B, or the window shrinks to the phone layout) reverts it.
  useEffect(() => () => stop(false), [stop]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || !event.isPrimary || drag.current) return;
      const handle = event.currentTarget;
      const wrapper = handle.closest<HTMLElement>('[data-slot="sidebar-wrapper"]');
      if (!wrapper) return;
      event.preventDefault();
      const controller = new AbortController();
      const { shownWidth: startWidth, maxWidth: max } = latest.current;
      const state: Drag = {
        wrapper,
        handle,
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth,
        startCss: wrapper.style.getPropertyValue('--sidebar-width'),
        max,
        current: startWidth,
        latestX: event.clientX,
        frame: 0,
        cursor: document.body.style.cursor,
        userSelect: document.body.style.userSelect,
        controller,
      };
      drag.current = state;
      handle.setPointerCapture?.(event.pointerId);
      wrapper.setAttribute('data-resizing', '');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      setResizing(true);

      const paint = () => {
        state.frame = 0;
        const px = clampWidth(state.startWidth + state.latestX - state.startX, state.max);
        if (px === state.current) return;
        state.current = px;
        wrapper.style.setProperty('--sidebar-width', `${px}px`);
        writeAria(handle, px);
      };
      const { signal } = controller;
      window.addEventListener(
        'pointermove',
        (move) => {
          state.latestX = move.clientX;
          if (!state.frame) state.frame = requestAnimationFrame(paint);
        },
        { signal },
      );
      window.addEventListener(
        'pointerup',
        (up) => {
          state.latestX = up.clientX;
          stop(true);
        },
        { signal },
      );
      window.addEventListener('pointercancel', () => stop(false), { signal });
      window.addEventListener(
        'keydown',
        (key) => {
          if (key.key !== 'Escape') return;
          key.preventDefault();
          stop(false);
        },
        { signal },
      );
      handle.addEventListener('lostpointercapture', () => stop(true), { signal });
    },
    [stop],
  );

  const step = useCallback((to: number) => {
    const { shownWidth: shown, maxWidth: max, onCommit: commit } = latest.current;
    const px = clampWidth(to, max);
    // Compared with the shown width, so a press that changes nothing on screen keeps a wider saved width that the
    // window clamps for now.
    if (px === shown) return;
    handleRef.current
      ?.closest<HTMLElement>('[data-slot="sidebar-wrapper"]')
      ?.style.setProperty('--sidebar-width', sidebarWidthCss(px));
    commit(px);
  }, []);

  const reset = useCallback(() => step(SIDEBAR_WIDTH.default), [step]);

  return { handleRef, maxWidth, shownWidth, resizing, onPointerDown, reset, step };
}
