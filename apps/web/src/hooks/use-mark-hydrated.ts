import { useEffect } from 'react';

/**
 * Sets `data-hydrated` on the document once the calling component and everything it renders have hydrated. The
 * server-rendered forms only submit via JS after this, and end-to-end tests wait for it before typing.
 *
 * The router renders each top-level route, meaning each direct child of the root however deep its path (`_app`,
 * `login`, `invite/$token`, ...), inside a Suspense boundary that React hydrates after the root document, so the root
 * cannot set the flag. A child of a top-level route without a component counts as top-level too, since that route
 * renders only an `<Outlet />`. Every component that can stand in for a top-level route calls this hook: each
 * top-level route's component, error and not-found components (the `_app` ones through `Shell`), the router's default
 * error and not-found pages, and the root error page. A parent's effects run after all of its children's, so by then
 * the whole page, its handlers and listeners (the command palette's Ctrl+K among them) are live.
 *
 * This holds only while nothing below the hook has a Suspense boundary of its own, which React hydrates after `Shell`
 * has set the flag. `test/mark-hydrated.test.tsx` fails on each way of getting one:
 * - a nested route's `pendingComponent`, `wrapInSuspense` (other than `false`) or `ssr` (other than `true`), the
 *   router's `defaultPendingComponent`, or a `defaultSsr` other than `true` in `createStart`;
 * - a nested route's `errorComponent` that the code splitter splits off: it becomes a lazy component with `preload`,
 *   and the router wraps every route whose error component has one in Suspense. `codeSplitGroupings` on the route (as
 *   in `_app`) or `codeSplittingOptions.defaultBehavior` in `vite.config.ts` must keep it in the route chunk.
 *   A split `notFoundComponent` does not add a boundary;
 * - a `<Suspense>` or `<Activity>` in any route's components or the components they import from the app's own
 *   modules. Components inside packages are not checked;
 * - lazy route modules (`createLazyFileRoute`, `.lazy.tsx`), which the test does not read and so rejects.
 */
export function useMarkHydrated(): void {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);
}
