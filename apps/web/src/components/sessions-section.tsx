import { useState } from 'react';
import { ConfirmDialog } from '~/components/row-actions';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { authClient } from '~/lib/auth-client';
import type { SignInSectionProps } from '~/lib/sign-in-settings';

const FAILED = 'The other sessions could not be signed out. Try again.';

/** The "Where you're signed in" section of the Sign-in page: signs out every session but this one. */
export function SessionsSection({ onChanged }: Pick<SignInSectionProps, 'onChanged'>) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const close = () => {
    setAsking(false);
    setError(null);
  };

  async function signOutOthers() {
    setError(null);
    setPending(true);
    try {
      if ((await authClient.revokeOtherSessions()).error) {
        setError(FAILED);
        return;
      }
    } catch {
      setError(FAILED);
      return;
    } finally {
      setPending(false);
    }
    close();
    setDone('All other sessions were signed out.');
    try {
      await onChanged();
    } catch {
      // The sessions are already signed out and nothing in this section depends on the reload.
    }
  }

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Where you're signed in
        </CardTitle>
        <CardDescription className="max-w-prose">
          Lost a device, or used a shared one? Sign out everywhere except here.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setDone(null);
              setError(null);
              setAsking(true);
            }}
          >
            Sign out of all other sessions
          </Button>
        </div>
        {/* Always mounted, so a screen reader announces the text when it appears. */}
        <p role="status" className={done ? 'text-sm text-muted-foreground' : 'sr-only'}>
          {done}
        </p>
      </CardContent>

      <ConfirmDialog
        open={asking}
        title="Sign out of all other sessions?"
        confirmLabel="Sign out other sessions"
        pending={pending}
        error={error}
        onCancel={close}
        onConfirm={() => void signOutOthers()}
      >
        <p>Every other browser and device will have to sign in again. This one stays signed in.</p>
      </ConfirmDialog>
    </Card>
  );
}
