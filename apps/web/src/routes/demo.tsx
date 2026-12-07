import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { Logo } from '~/components/logo';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Progress } from '~/components/ui/progress';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';
import { ApiError, apiSend } from '~/lib/api-client';
import { demoStartFailure, type DemoStartFailure } from '~/lib/demo';
import { getSessionFn } from '~/server/api';

export const Route = createFileRoute('/demo')({
  // `POST /api/demo` would replace the session cookie of a visitor who is signed in, so they go to their dashboard.
  beforeLoad: async () => {
    if (await getSessionFn()) throw redirect({ to: '/dashboard' });
  },
  head: () => ({ meta: [{ title: 'Demo - money-tracker.online' }] }),
  component: DemoPage,
});

/**
 * Starts a demo from the app's own origin (the API checks it) and opens the dashboard of the new account. The
 * start waits for hydration, so it runs once, in the browser.
 */
function DemoPage() {
  useMarkHydrated();
  const router = useRouter();
  const [failure, setFailure] = useState<DemoStartFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef<number | null>(null);
  const heading = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // React runs this effect twice in development; a second POST would start a second demo.
    if (started.current === attempt) return;
    started.current = attempt;
    void (async () => {
      try {
        await apiSend('POST', '/api/demo');
        await router.invalidate({ sync: false });
        await router.navigate({ to: '/dashboard' });
      } catch (error) {
        setFailure(demoStartFailure(error instanceof ApiError ? error.status : undefined));
      }
    })();
  }, [attempt, router]);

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
                  <Button
                    variant="outline"
                    onClick={() => {
                      setFailure(null);
                      setAttempt((n) => n + 1);
                    }}
                  >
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
        </CardContent>
      </Card>
    </main>
  );
}
