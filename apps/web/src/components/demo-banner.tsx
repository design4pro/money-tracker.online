import { useRouter } from '@tanstack/react-router';
import { Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { useHydrated } from '~/hooks/use-hydrated';
import { authClient } from '~/lib/auth-client';
import { formatRemaining, nextTickDelay } from '~/lib/demo';

/**
 * Tells the visitor of a demo account that the data is sample data and how long the demo lasts, and offers sign-up.
 * The countdown runs on the client from `expiresAt` and re-renders only when its text changes. At zero the visitor is
 * signed out, which removes the demo if the API has not yet, and lands on the sign-in page with a notice. "Sign up"
 * signs out the same way (the demo account is removed) and opens the sign-up form, whose account starts empty.
 *
 * The time left depends on the browser's clock, so it renders only once `useHydrated` is `true`, and the hydrating
 * render matches the server's markup.
 */
export function DemoBanner({ expiresAt }: { expiresAt: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const expiresMs = Date.parse(expiresAt);
  const [now, setNow] = useState(() => Date.now());
  const leaving = useRef(false);
  const remaining = expiresMs - now;

  async function leave(search: { demo: 'ended' } | { mode: 'sign-up' }) {
    if (leaving.current) return;
    leaving.current = true;
    try {
      await authClient.signOut();
    } catch {
      // The session ends at the expiry anyway, and the sweep removes the account.
    }
    await router.navigate({ to: '/login', search });
  }

  useEffect(() => {
    if (remaining <= 0) {
      void leave({ demo: 'ended' });
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), nextTickDelay(remaining));
    return () => clearTimeout(timer);
    // `leave` only reads refs and the router, which do not change what this effect should do.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining]);

  return (
    <Alert variant="info" role="status" className="mb-6">
      <Info aria-hidden="true" />
      <AlertTitle className="line-clamp-none">You're exploring a demo with sample data.</AlertTitle>
      <AlertDescription>
        <p>
          {hydrated && `It resets in ${formatRemaining(remaining)}. `}Signing up removes the demo, and your new account
          starts empty.
        </p>
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void leave({ mode: 'sign-up' })}>
          Sign up
        </Button>
      </AlertDescription>
    </Alert>
  );
}
