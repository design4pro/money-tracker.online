import { Link, useRouter, useRouterState, type ErrorComponentProps } from '@tanstack/react-router';
import { RotateCw } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';

/** A dropped connection shows up as a fetch failure; anything else is a server-side problem. */
function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  // oxlint-disable-next-line mt/no-error-text-parsing -- the browser network error text (fetch TypeError), not an API error; no code exists
  return /fetch|network|load failed/i.test(message)
    ? 'The connection dropped while the page was loading. Check that you are online, then try again.'
    : 'Something on our side failed while loading this page. Try again in a moment.';
}

/** True below the app shell's page area. The shell sets it; everything else (sign-in pages, the root) is outside. */
export const InShell = createContext(false);

/** Inside the app shell the page area already has its padding; outside it the error adds its own. */
function PageArea({ children }: { children: ReactNode }) {
  return useContext(InShell) ? children : <div className="w-full px-4 py-6 md:px-8 md:py-8">{children}</div>;
}

/**
 * The body of a failed page: a heading, what went wrong, "Try again" and, except on the dashboard itself, a link to
 * the dashboard. Both buttons are outline: the header keeps the one primary action.
 */
function LoadFailed({ message, onRetry }: { message: string; onRetry: () => Promise<void> }) {
  const [retrying, setRetrying] = useState(false);
  const onDashboard = useRouterState({ select: (state) => state.location.pathname === '/dashboard' });

  async function retry() {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  }

  return (
    <section role="alert" aria-labelledby="route-error-title" className="max-w-xl py-8">
      <h1 id="route-error-title" className="text-2xl font-semibold">
        This page didn’t load
      </h1>
      <p className="mt-3 text-muted-foreground">{message}</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void retry()} disabled={retrying}>
          <RotateCw aria-hidden="true" className={retrying ? 'animate-spin' : undefined} />
          Try again
        </Button>
        {!onDashboard && (
          <Button variant="outline" asChild>
            <Link to="/dashboard">Go to the dashboard</Link>
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * Shown in place of a page whose loader threw. Inside the app shell navigation stays usable, and "Try again"
 * reloads only the page's data. As the router's default error page it can replace a whole top-level route, so it
 * sets `data-hydrated` itself.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  useMarkHydrated();
  const router = useRouter();
  return (
    <PageArea>
      <LoadFailed
        message={describe(error)}
        onRetry={async () => {
          reset();
          await router.invalidate({ sync: true });
        }}
      />
    </PageArea>
  );
}

/**
 * Shown when a page loaded but its main data came back empty (the API answered with an error). `what` names that
 * data in the sentence, such as "The budget". "Try again" reloads the page's data.
 */
export function PageDataError({ what }: { what: string }) {
  const router = useRouter();
  return (
    <LoadFailed
      message={`${what} could not be loaded. Try again in a moment.`}
      onRetry={() => router.invalidate({ sync: true })}
    />
  );
}

/**
 * An address that matches no page, shown inside the shell. As the router's default not-found page it can replace a
 * whole top-level route, so it sets `data-hydrated` itself.
 */
export function NotFound() {
  useMarkHydrated();
  return (
    <section aria-labelledby="not-found-title" className="max-w-xl py-8">
      <h1 id="not-found-title" className="text-2xl font-semibold">
        Page not found
      </h1>
      <p className="mt-3 text-muted-foreground">
        Nothing lives at this address. It may have moved, or the link may be mistyped.
      </p>
      <div className="mt-6">
        <Button variant="outline" asChild>
          <Link to="/dashboard">Go to the dashboard</Link>
        </Button>
      </div>
    </section>
  );
}

/**
 * A slim bar along the top edge while a page loads. It appears only after 150ms, so quick navigations do not
 * flicker. Screen readers hear "Loading" through the live region.
 */
export function RouteProgress() {
  const loading = useRouterState({ select: (state) => state.status === 'pending' });
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!loading) {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, [loading]);

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden transition-opacity duration-200 data-[visible=false]:opacity-0"
        data-visible={visible}
      >
        {visible && <div className="route-progress h-full w-1/3 rounded-r-full bg-primary" />}
      </div>
      {/* A bare live region, not role="status": forms on the page own the status role for their own messages. */}
      <span aria-live="polite" className="sr-only">
        {visible ? 'Loading' : ''}
      </span>
    </>
  );
}
