import { useState } from 'react';
import { LocalDate } from '~/components/local-date-time';
import { ConfirmDialog } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { authClient } from '~/lib/auth-client';
import { deviceName } from '~/lib/device-name';
import type { SignInSectionProps } from '~/lib/sign-in-settings';

import type { SignInSessionDto } from '@mt/shared';

const FAILED = 'The other sessions could not be signed out. Try again.';

type Props = Pick<SignInSectionProps, 'onChanged'> & { sessions: SignInSessionDto[] };

/** This device first, then the most recently active. */
const inListOrder = (a: SignInSessionDto, b: SignInSessionDto) =>
  Number(b.current) - Number(a.current) || b.updatedAt.localeCompare(a.updatedAt);

/**
 * The "Where you're signed in" section of the Sign-in page: lists the user's sessions and signs out every one but this
 * one.
 */
export function SessionsSection({ sessions, onChanged }: Props) {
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
      // The sessions are already signed out; only the list is out of date until the next visit.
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
        <ul aria-label="Sessions" className="divide-y">
          {sessions.toSorted(inListOrder).map((session) => (
            <li key={session.id} className="grid gap-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{deviceName(session.userAgent ?? '', 'Unknown device')}</span>
                {session.current && <Badge variant="info">This device</Badge>}
              </div>
              <span className="text-caption text-muted-foreground">
                Signed in <LocalDate value={session.createdAt} /> · Last active <LocalDate value={session.updatedAt} />
              </span>
            </li>
          ))}
        </ul>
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
