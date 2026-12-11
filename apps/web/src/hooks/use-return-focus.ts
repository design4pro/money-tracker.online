import { useState, type RefObject } from 'react';

/**
 * The element that has focus now, as the place to return to later. An item in a menu is gone once the menu closes,
 * so for one of those it is the button that opened the menu.
 */
function focusOrigin(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const menu = active.closest('[role="menu"]');
  if (!menu) return active;
  const trigger = menu.getAttribute('aria-labelledby');
  return trigger ? document.getElementById(trigger) : null;
}

/**
 * Gives a dialog's focus back when it closes. When `open` turns true, it notes what had focus, which is still the
 * opener, since the dialog has not rendered yet. Forms inside the dialog move focus on their own, so Radix's own
 * record of the opener is not reliable. On close it focuses that element, or `fallback` if the opener is gone
 * (a deleted row) or disabled, or there was none (the dialog was open from the start). Pass the result as
 * `onCloseAutoFocus`.
 */
export function useReturnFocus(open: boolean, fallback?: RefObject<HTMLElement | null>) {
  const [wasOpen, setWasOpen] = useState(open);
  const [origin, setOrigin] = useState<HTMLElement | null>(() => (open ? focusOrigin() : null));
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOrigin(focusOrigin());
  }
  return (event: Event) => {
    const target = [origin, fallback?.current].find((element) => element?.isConnected && !element.matches(':disabled'));
    if (!target) return;
    event.preventDefault();
    target.focus();
  };
}
