import { useId, useState } from 'react';
import { LocalDate } from '~/components/local-date-time';
import { ConfirmDialog } from '~/components/row-actions';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { authClient } from '~/lib/auth-client';
import { deviceName } from '~/lib/device-name';
import type { SignInSectionProps } from '~/lib/sign-in-settings';

import type { SignInSessionDto } from '@mt/shared';

const nameOf = (session: SignInSessionDto) => deviceName(session.userAgent ?? '', 'Unknown device');

type Props = Pick<SignInSectionProps, 'onChanged'> & { sessions: SignInSessionDto[] };

/** This device first, then the most recently active. */
const inListOrder = (a: SignInSessionDto, b: SignInSessionDto) =>
  Number(b.current) - Number(a.current) || b.updatedAt.localeCompare(a.updatedAt);

/**
 * The "Where you're signed in" section of the Sign-in page: lists the user's sessions and signs out one of the others,
 * or all of them. This device has no control here: the app's Sign out ends its session.
 */
export function SessionsSection({ sessions, onChanged }: Props) {
  const id = useId();
  const [askingOthers, setAskingOthers] = useState(false);
  const [leaving, setLeaving] = useState<SignInSessionDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const close = () => {
    setAskingOthers(false);
    setLeaving(null);
    setError(null);
  };

  const ask = (open: () => void) => {
    setDone(null);
    setError(null);
    open();
  };

  /** A confirmed sign-out: its dialog closes on success and keeps the failure inside itself. */
  async function signOut(call: () => Promise<boolean>, succeeded: string, failed: string) {
    setError(null);
    setPending(true);
    try {
      if (!(await call())) {
        setError(failed);
        return;
      }
    } catch {
      setError(failed);
      return;
    } finally {
      setPending(false);
    }
    close();
    setDone(succeeded);
    try {
      await onChanged();
    } catch {
      // The sign-out already happened; only the list is out of date until the next visit.
    }
  }

  const signOutOthers = () =>
    signOut(
      async () => !(await authClient.revokeOtherSessions()).error,
      'All other sessions were signed out.',
      'The other sessions could not be signed out. Try again.',
    );

  const signOutOne = (session: SignInSessionDto) =>
    signOut(
      async () => {
        const { error } = await authClient.$fetch('/session/revoke', { method: 'POST', body: { id: session.id } });
        // Not found: the session has already ended, which is what was asked for.
        return !error || error.status === 404;
      },
      `${nameOf(session)} was signed out.`,
      'The session could not be signed out. Try again.',
    );

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Where you're signed in
        </CardTitle>
        <CardDescription className="max-w-prose">
          Lost a device, or used a shared one? Sign it out, or sign out everywhere except here.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul aria-label="Sessions" className="divide-y">
          {sessions.toSorted(inListOrder).map((session) => (
            <li key={session.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
              <div className="grid min-w-0 gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{nameOf(session)}</span>
                  {session.current && <Badge variant="info">This device</Badge>}
                </div>
                {/* Tells apart the buttons of two sessions on the same kind of device. */}
                <span id={`${id}-${session.id}`} className="text-caption text-muted-foreground">
                  Signed in <LocalDate value={session.createdAt} /> · Last active{' '}
                  <LocalDate value={session.updatedAt} />
                </span>
              </div>
              {!session.current && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 pointer-coarse:min-h-11"
                  aria-label={`Sign out ${nameOf(session)}`}
                  aria-describedby={`${id}-${session.id}`}
                  onClick={() => ask(() => setLeaving(session))}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div>
          <Button type="button" variant="outline" onClick={() => ask(() => setAskingOthers(true))}>
            Sign out of all other sessions
          </Button>
        </div>
        {/* Always mounted, so a screen reader announces the text when it appears. */}
        <p role="status" className={done ? 'text-sm text-muted-foreground' : 'sr-only'}>
          {done}
        </p>
      </CardContent>

      <ConfirmDialog
        open={leaving !== null}
        title={leaving ? `Sign out ${nameOf(leaving)}?` : ''}
        confirmLabel="Sign out session"
        pending={pending}
        error={error}
        onCancel={close}
        onConfirm={() => leaving && void signOutOne(leaving)}
      >
        <p>It will have to sign in again. Your other sessions stay signed in.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={askingOthers}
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
