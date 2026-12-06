import { useId, useState, type FormEvent } from 'react';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { authClient } from '~/lib/auth-client';

import type { AuthFeaturesDto } from '@mt/shared';

type Mode = 'sign-in' | 'sign-up';

/** Where the link in a verification email lands: the login page, which reports the outcome, then `callbackURL`. */
export function verificationURL(callbackURL: string): string {
  return `/login?verified=1&redirect=${encodeURIComponent(callbackURL)}`;
}

/**
 * What the login page says after a verification link. Better Auth appends `error` (TOKEN_EXPIRED, INVALID_TOKEN,
 * ...) to the link's callback URL when the token is rejected; without it the address is verified.
 */
export function verificationOutcome(
  verified: boolean | undefined,
  error: string | undefined,
): { notice: string | null; error: string | null } {
  if (!verified) return { notice: null, error: null };
  if (!error) return { notice: 'Your email address is verified. Sign in to continue.', error: null };
  return {
    notice: null,
    error:
      error === 'TOKEN_EXPIRED'
        ? 'This verification link has expired. Sign in to get a new one.'
        : 'This verification link is not valid. Sign in to get a new one.',
  };
}

/** Email + password form; the same form creates an account in `sign-up` mode. */
export function LoginForm({
  onSuccess,
  features = { emailVerification: false, google: false, github: false },
  callbackURL = '/accounts',
  initialNotice = null,
  initialError = null,
  initialMode = 'sign-in',
}: {
  onSuccess: () => void | Promise<void>;
  features?: AuthFeaturesDto;
  /** Where an OAuth sign-in or an email link lands afterwards. */
  callbackURL?: string;
  initialNotice?: string | null;
  initialError?: string | null;
  /** Which form shows first; the marketing site's "Try free" opens `sign-up`. */
  initialMode?: Mode;
}) {
  const id = useId();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [error, setError] = useState<string | null>(initialError);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(initialNotice);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    setError(null);
    setNotice(null);
    setPending(true);
    // Signing in with an unverified address sends a new link, so both calls say where it lands.
    const verifyURL = verificationURL(callbackURL);
    const result =
      mode === 'sign-in'
        ? await authClient.signIn.email({ email, password, callbackURL: verifyURL })
        : await authClient.signUp.email({ email, password, name: String(form.get('name')), callbackURL: verifyURL });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? 'Something went wrong. Try again.');
      return;
    }
    // With email configured the account exists but has no session until the address is verified.
    if (mode === 'sign-up' && features.emailVerification) {
      setNotice(`We sent a verification link to ${email}. Open it, then sign in.`);
      setMode('sign-in');
      return;
    }
    await onSuccess();
  }

  async function handleSocial(provider: 'google' | 'github') {
    setError(null);
    const result = await authClient.signIn.social({ provider, callbackURL });
    if (result.error) setError(result.error.message ?? 'Something went wrong. Try again.');
  }

  const isSignUp = mode === 'sign-up';

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {isSignUp ? 'Create account' : 'Sign in'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid gap-4">
          {isSignUp && (
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input id={`${id}-name`} name="name" autoComplete="name" required />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
            <Input id={`${id}-email`} name="email" type="email" autoComplete="email" required />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-password`}>Password</FieldLabel>
            <Input
              id={`${id}-password`}
              name="password"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              minLength={8}
              required
            />
          </Field>
          {notice && (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          )}
          {/* role=alert announces the failure to screen readers without moving focus. */}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            {isSignUp ? 'Create account' : 'Sign in'}
          </Button>
          {features.emailVerification && !isSignUp && (
            <a href="/forgot-password" className="text-center text-sm underline underline-offset-4">
              Forgot your password?
            </a>
          )}
          {(features.google || features.github) && (
            <div className="grid gap-2" role="group" aria-label="Other ways to sign in">
              {features.google && (
                <Button type="button" variant="outline" onClick={() => handleSocial('google')}>
                  Continue with Google
                </Button>
              )}
              {features.github && (
                <Button type="button" variant="outline" onClick={() => handleSocial('github')}>
                  Continue with GitHub
                </Button>
              )}
            </div>
          )}
          <Button type="button" variant="link" onClick={() => setMode(isSignUp ? 'sign-in' : 'sign-up')}>
            {isSignUp ? 'Already have an account? Sign in' : 'No account yet? Create one'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
