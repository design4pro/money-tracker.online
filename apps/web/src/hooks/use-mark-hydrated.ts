import { useEffect } from 'react';

/**
 * Sets `data-hydrated` on the document once the calling component and everything it renders have hydrated. The
 * server-rendered forms only submit via JS after this, and end-to-end tests wait for it before typing.
 *
 * The router renders each page's top-level route (`_app`, `login`, ...) inside a Suspense boundary that React
 * hydrates after the root document, so the root cannot set the flag. Instead every top-level route component calls
 * this hook, and every route component that renders the root document without an outlet (the root error page) does
 * too. A parent's effects run after all of its children's, so by then the whole page, its handlers and listeners
 * (the command palette's Ctrl+K among them) are live.
 */
export function useMarkHydrated(): void {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);
}
