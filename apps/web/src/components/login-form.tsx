import { WebAuthnAbortService } from '@simplewebauthn/browser';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { authClient } from '~/lib/auth-client';
import { isPasskeyCancel } from '~/lib/passkey';

import { USER_NAME_MAX_LENGTH, type AuthFeaturesDto } from '@mt/shared';
import { verificationURL } from '@mt/shared/app-paths';

type Mode = 'sign-in' | 'sign-up';

/** A sign-in challenge lives five minutes, so a waiting autofill suggestion is renewed before that. */
const AUTOFILL_RENEW_MS = 4 * 60_000;

const PASSKEY_FAILED = 'That passkey did not work. Try again, or sign in with your password.';

const PROVIDER_NAMES: Record<string, string> = { google: 'Google', github: 'GitHub' };

/** What the login page says when an OAuth sign-in gave up waiting for its provider (`error=provider_timeout`). */
export function providerTimeoutMessage(provider: string | undefined) {
  return `${PROVIDER_NAMES[provider ?? ''] ?? 'The sign-in provider'} didn't answer. Try again.`;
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

/**
 * Offers the passkeys of this device as an autofill suggestion on the `webauthn` field while `active`, in browsers
 * that can. `onResult` gets the outcome once the user picks one; a failure before that is not reported, since the user
 * did not ask for anything yet.
 */
function usePasskeyAutofill(active: boolean, onResult: (failure: object | null) => void) {
  const [round, setRound] = useState(0);
  const report = useRef(onResult);
  report.current = onResult;

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    const offer = async () => {
      const available = await window.PublicKeyCredential?.isConditionalMediationAvailable?.();
      if (!available || stopped) return;
      renewal = setTimeout(() => setRound((n) => n + 1), AUTOFILL_RENEW_MS);
      let picked = false;
      const result = await authClient.signIn.passkey({
        autoFill: true,
        // These reach the verification request only, which the client sends once a suggestion is picked.
        fetchOptions: {
          onRequest: () => {
            picked = true;
          },
        },
      });
      if (!stopped && (picked || !result.error)) report.current(result.error);
    };
    // The suggestion is an extra the user did not ask for: without it the button and the password still work.
    void offer().catch(() => {});
    return () => {
      stopped = true;
      clearTimeout(renewal);
      WebAuthnAbortService.cancelCeremony();
    };
  }, [active, round]);
}

/**
 * Email + password form; the same form creates an account in `sign-up` mode. Signing in also takes a passkey, from a
 * button or from the email field's autofill.
 */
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
  const [prompting, setPrompting] = useState(false);

  async function passkeyResult(failure: object | null) {
    if (!failure) await onSuccess();
    else if (!isPasskeyCancel(failure)) setError(PASSKEY_FAILED);
  }

  // The button's own prompt replaces the suggestion, which returns once that prompt is over.
  usePasskeyAutofill(mode === 'sign-in' && !prompting, passkeyResult);

  async function handlePasskey() {
    setError(null);
    setNotice(null);
    setPrompting(true);
    try {
      await passkeyResult((await authClient.signIn.passkey()).error);
    } catch {
      setError(PASSKEY_FAILED);
    } finally {
      setPrompting(false);
    }
  }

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
              <Input id={`${id}-name`} name="name" autoComplete="name" maxLength={USER_NAME_MAX_LENGTH} required />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
            <Input
              id={`${id}-email`}
              name="email"
              type="email"
              autoComplete={isSignUp ? 'email' : 'username webauthn'}
              required
            />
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
          {(!isSignUp || features.google || features.github) && (
            <div className="grid gap-2" role="group" aria-label="Other ways to sign in">
              {!isSignUp && (
                <Button type="button" variant="outline" disabled={prompting} onClick={handlePasskey}>
                  Sign in with passkey
                </Button>
              )}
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
