import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * `false` on the server and while React hydrates, `true` from the render right after. Values that depend on the
 * browser, such as the reader's time zone, render only once this is `true`, so the hydrating render matches the
 * server's markup.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
