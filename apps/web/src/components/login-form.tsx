import { useId, useState, type FormEvent } from 'react';
import { Alert } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { authClient } from '~/lib/auth-client';
import type { LoginNotice } from '~/lib/login-notice';

import type { AuthFeaturesDto } from '@mt/shared';

type Mode = 'sign-in' | 'sign-up';

/** Email + password form; the same form creates an account in `sign-up` mode. */
export function LoginForm({
  onSuccess,
  features = { emailVerification: false, google: false, github: false },
  callbackURL = '/accounts',
  initialNotice = null,
}: {
  onSuccess: () => void | Promise<void>;
  features?: AuthFeaturesDto;
  /** Where an OAuth sign-in or an email link lands afterwards. */
  callbackURL?: string;
  /** Outcome of an emailed link the user just followed (verified address, changed password, bad link). */
  initialNotice?: LoginNotice | null;
}) {
  const id = useId();
  const [mode, setMode] = useState<Mode>('sign-in');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    setError(null);
    setPending(true);
    const result =
      mode === 'sign-in'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: String(form.get('name')), callbackURL });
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
        <CardTitle>{isSignUp ? 'Create account' : 'Sign in'}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {initialNotice?.kind === 'success' && (
          <p
            role="status"
            className="rounded-md border border-success bg-success-tint px-3 py-2 text-sm text-foreground"
          >
            {initialNotice.message}
          </p>
        )}
        {initialNotice?.kind === 'error' && <Alert>{initialNotice.message}</Alert>}
        <form onSubmit={handleSubmit} className="grid gap-4">
          {isSignUp && (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-name`}>Name</Label>
              <Input id={`${id}-name`} name="name" autoComplete="name" required />
            </div>
          )}
          <div className="grid gap-2">
            <Label htmlFor={`${id}-email`}>Email</Label>
            <Input id={`${id}-email`} name="email" type="email" autoComplete="email" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-password`}>Password</Label>
            <Input
              id={`${id}-password`}
              name="password"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              minLength={8}
              required
            />
          </div>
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
