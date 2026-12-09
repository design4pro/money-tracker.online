import { useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';

/** Escape presses that a dialog turned down because focus was in another dialog. */
const passedOn = new WeakSet<Event>();

/**
 * Makes Escape close the dialog that holds focus. Radix hands Escape to a dialog opened over another one only a render
 * or two after that dialog has shown and taken focus. A press in between reaches the dialog underneath, which would
 * close behind the new one. With these props the dialog underneath turns such a press down, and the dialog holding
 * focus closes itself through `onClose`. Spread the result onto the dialog's content.
 */
export function useDialogEscape(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  return {
    ref,
    /** Radix calls this on the dialog it takes to be on top. */
    onEscapeKeyDown(event: KeyboardEvent) {
      const owner = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
      if (!owner || owner === ref.current) return;
      event.preventDefault();
      passedOn.add(event);
    },
    onKeyDown(event: ReactKeyboardEvent) {
      if (passedOn.has(event.nativeEvent) && ref.current?.contains(event.target as Node)) onClose();
    },
  };
}
