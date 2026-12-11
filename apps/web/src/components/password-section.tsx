import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Refusal } from '~/components/refusal';
import { SectionError } from '~/components/section-error';
import { SignInAgainDialog } from '~/components/sign-in-again-dialog';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { authClient } from '~/lib/auth-client';
import { DEMO_REFUSAL } from '~/lib/demo';
import type { SignInSectionProps } from '~/lib/sign-in-settings';

import type { SignInAccountDto } from '@mt/shared';

interface Props extends SignInSectionProps {
  /** `null` when they could not be read. */
  accounts: SignInAccountDto[] | null;
}

const SAVE_FAILED = 'Your password could not be saved. Try again.';

/** What the user reads for each refusal of the server; any other failure reads as `SAVE_FAILED`. */
const REFUSALS: Record<string, string> = {
  INVALID_PASSWORD: 'Current password is incorrect.',
  PASSWORD_ALREADY_SET: 'This account already has a password. Enter it to change it.',
  PASSWORD_TOO_SHORT: 'Use at least 8 characters.',
  PASSWORD_TOO_LONG: 'Use at most 128 characters.',
};

/** Changes the user's password, or sets the first one for a user who signs in with Google or GitHub only. */
export function PasswordSection({ accounts, demo, onChanged, onSignInAgain }: Props) {
  const id = useId();
  const [alreadySet, setAlreadySet] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  if (!accounts) return <SectionError title="Password" what="Your password settings" onRetry={onChanged} />;

  const hasPassword = alreadySet || accounts.some((account) => account.providerId === 'credential');
  const refusal = demo ? DEMO_REFUSAL[hasPassword ? 'changePassword' : 'setPassword'] : undefined;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const newPassword = String(values.get('newPassword'));
    setSaved(null);
    if (newPassword !== values.get('confirmPassword')) {
      setError('Passwords do not match.');
      return;
    }
    setError(null);
    setPending(true);
    try {
      const { error: failure } = hasPassword
        ? await authClient.changePassword({
            currentPassword: String(values.get('currentPassword')),
            newPassword,
            // Whoever else is signed in loses access; the server gives this browser a new session.
            revokeOtherSessions: true,
          })
        : await authClient.$fetch('/password/set', { method: 'POST', body: { newPassword } });
      const code = (failure as { code?: string } | null)?.code;
      if (code === 'SESSION_NOT_FRESH') {
        setStale(true);
        return;
      }
      if (failure) setError((code && REFUSALS[code]) || SAVE_FAILED);
      else {
        form.reset();
        setSaved(hasPassword ? 'Your password was changed.' : 'Your password is set.');
      }
      if (code === 'PASSWORD_ALREADY_SET') setAlreadySet(true);
      // A first password changes which form this is, and a changed one ends the other sessions.
      if (!failure || code === 'PASSWORD_ALREADY_SET') await onChanged();
    } catch {
      setError(SAVE_FAILED);
    } finally {
      setPending(false);
    }
  }

  const field = (name: string, label: string, props: { autoComplete: string; minLength?: number }) => (
    <Field>
      <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
      <Input id={`${id}-${name}`} name={name} type="password" required disabled={demo} {...props} />
    </Field>
  );

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          Password
        </CardTitle>
        <CardDescription className="max-w-prose">
          {hasPassword
            ? 'Change the password you sign in with.'
            : 'You have no password yet. Set one to also sign in with your email.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="grid max-w-md gap-4">
          {hasPassword && field('currentPassword', 'Current password', { autoComplete: 'current-password' })}
          {field('newPassword', 'New password', { autoComplete: 'new-password', minLength: 8 })}
          {field('confirmPassword', 'Confirm new password', { autoComplete: 'new-password', minLength: 8 })}
          <FormError message={error} />
          {/* Always mounted, so a screen reader announces the text when it appears. */}
          <p role="status" className={saved ? 'text-sm text-muted-foreground' : 'sr-only'}>
            {saved}
          </p>
          <div>
            <Button
              type="submit"
              variant="outline"
              disabled={pending || demo}
              aria-describedby={refusal ? `${id}-refusal` : undefined}
            >
              {hasPassword ? 'Change password' : 'Set password'}
            </Button>
          </div>
          {refusal && <Refusal id={`${id}-refusal`}>{refusal}</Refusal>}
        </form>
      </CardContent>

      <SignInAgainDialog
        open={stale}
        onClose={() => setStale(false)}
        title="Sign in again to set a password"
        description="Setting a password needs a sign-in from the last 24 hours. Sign in again and you will come back to this page."
        onSignInAgain={onSignInAgain}
      />
    </Card>
  );
}
