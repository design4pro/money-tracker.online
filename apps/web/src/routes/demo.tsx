import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { Logo } from '~/components/logo';
import { Turnstile, type TurnstileHandle } from '~/components/turnstile';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Progress } from '~/components/ui/progress';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';
import { ApiError, apiSend } from '~/lib/api-client';
import { CHALLENGE_NOT_LOADED, demoStartFailure, type DemoStartFailure } from '~/lib/demo';
import { getDemoSiteKeyFn, getSessionFn } from '~/server/api';

export const Route = createFileRoute('/demo')({
  // `POST /api/demo` would replace the session cookie of a visitor who is signed in, so they go to their dashboard.
  beforeLoad: async () => {
    if (await getSessionFn()) throw redirect({ to: '/dashboard' });
  },
  loader: async () => ({ siteKey: await getDemoSiteKeyFn() }),
  head: () => ({ meta: [{ title: 'Demo - money-tracker.online' }] }),
  component: DemoPage,
});

/**
 * Starts a demo from the app's own origin (the API checks it) and opens the dashboard of the new account. The start
 * waits for a Turnstile token (ADR-0011), which the widget produces by itself unless Cloudflare asks for a click.
 */
function DemoPage() {
  useMarkHydrated();
  const router = useRouter();
  const { siteKey } = Route.useLoaderData();
  const [failure, setFailure] = useState<DemoStartFailure | null>(() =>
    siteKey ? null : demoStartFailure({ code: 'not_found' }),
  );
  const turnstile = useRef<TurnstileHandle>(null);
  // Set from the first token (or widget error) of a run until "Try again": the widget can report more than once, and a
  // second POST would start a second demo.
  const settled = useRef(false);
  const heading = useRef<HTMLDivElement>(null);

  async function start(token: string) {
    if (settled.current) return;
    settled.current = true;
    try {
      await apiSend('POST', '/api/demo', { token });
      await router.invalidate({ sync: false });
      await router.navigate({ to: '/dashboard' });
    } catch (error) {
      setFailure(demoStartFailure(error instanceof ApiError ? error : {}));
    }
  }

  function widgetFailed() {
    if (settled.current) return;
    settled.current = true;
    setFailure(demoStartFailure({ code: CHALLENGE_NOT_LOADED }));
  }

  function retry() {
    setFailure(null);
    settled.current = false;
    turnstile.current?.reset();
  }

  // The retry button disappears with the failure, so focus would fall to the body; the failure heading takes it.
  useEffect(() => {
    if (failure) heading.current?.focus();
  }, [failure]);

  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 px-4">
      <Logo className="h-8" />
      <Card className="w-full">
        <CardHeader>
          <CardTitle ref={heading} role="heading" aria-level={1} tabIndex={-1} className="outline-none">
            {failure ? 'The demo did not start' : 'Preparing your demo...'}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {failure ? (
            <>
              <p role="alert" className="text-sm">
                {failure.message}
              </p>
              <p className="text-sm text-muted-foreground">
                Creating an account takes a minute and starts empty, with all of the app available.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to="/login" search={{ mode: 'sign-up' }}>
                    Create an account
                  </Link>
                </Button>
                {failure.canRetry && (
                  <Button variant="outline" onClick={retry}>
                    Try again
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <Progress aria-label="Preparing your demo" className="animate-pulse" />
              <p role="status" className="text-sm text-muted-foreground">
                Setting up sample accounts and transactions. This takes a few seconds.
              </p>
            </>
          )}
          {siteKey && (
            // Kept while a failure shows, so "Try again" can reset it.
            <div className={failure ? 'hidden' : undefined}>
              <Turnstile ref={turnstile} siteKey={siteKey} onToken={start} onError={widgetFailed} />
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
