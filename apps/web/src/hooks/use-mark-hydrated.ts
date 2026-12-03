import { useEffect } from 'react';

/**
 * Sets `data-hydrated` on the document once the calling component and everything it renders have hydrated. The
 * server-rendered forms only submit via JS after this, and end-to-end tests wait for it before typing.
 *
 * The router renders each page's top-level route (`_app`, `login`, ...) inside a Suspense boundary that React
 * hydrates after the root document, so the root cannot set the flag. Instead every component that can stand in for
 * a top-level route calls this hook: each top-level route's component, error and not-found components (the `_app`
 * ones through `Shell`), the router's default error and not-found pages, and the root error page. A parent's effects
 * run after all of its children's, so by then the whole page, its handlers and listeners (the command palette's
 * Ctrl+K among them) are live.
 *
 * This holds only while nothing below a top-level route has a Suspense boundary of its own. A route's
 * `pendingComponent`, `wrapInSuspense` or `ssr: false`, or the router's `defaultPendingComponent`, gives the nested
 * page one, and React then hydrates that page after `Shell` has set the flag. `test/mark-hydrated.test.tsx` fails on
 * those options.
 */
export function useMarkHydrated(): void {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);
}
