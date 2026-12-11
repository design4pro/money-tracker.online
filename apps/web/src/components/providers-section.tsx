import { useEffect, useId, useRef, useState } from 'react';
import { FormError } from '~/components/form-error';
import { Refusal } from '~/components/refusal';
import { ConfirmDialog } from '~/components/row-actions';
import { SectionError } from '~/components/section-error';
import { SignInAgainDialog } from '~/components/sign-in-again-dialog';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { authClient } from '~/lib/auth-client';
import { connectFailedMessage, rememberConnecting, takeConnectError } from '~/lib/connect-error';
import { DEMO_REFUSAL } from '~/lib/demo';
import { PROVIDERS, type Provider } from '~/lib/providers';
import type { SignInSectionProps } from '~/lib/sign-in-settings';

import type { AuthFeaturesDto, SignInAccountDto } from '@mt/shared';

interface Props extends SignInSectionProps {
  /** `null` when they could not be read. */
  accounts: SignInAccountDto[] | null;
  /** Which providers are configured; `null` when that could not be read. */
  features: AuthFeaturesDto | null;
  /** The user's address: a provider account can be connected only when it uses the same one. */
  email: string;
}

const TITLE = 'Google and GitHub';

/** Where the provider sends the user back to, after a success and after a failure. */
const RETURN_PATH = '/settings/sign-in';

const lastMethodMessage = (name: string) => `Set a password or connect another provider before disconnecting ${name}.`;

const disconnectFailedMessage = (name: string) => `Couldn't disconnect ${name}. Try again.`;

/** Which of the configured providers the user can sign in with. Absent when none is configured. */
export function ProvidersSection({ features, accounts, email, demo, onChanged, onSignInAgain }: Props) {
  const id = useId();
  const heading = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The link the open dialog is about; it stays set while the dialog closes, so its text does not change.
  const [target, setTarget] = useState<{ provider: Provider; accountId: string } | null>(null);
  const [dialog, setDialog] = useState<'confirm' | 'signInAgain' | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // In an effect: the server renders the page without the browser's storage.
  useEffect(() => {
    const message = takeConnectError(email);
    if (message) setError(message);
  }, [email]);
  const configured = features && PROVIDERS.filter((provider) => features[provider.id]);

  if (configured?.length === 0) return null;
  if (!configured || !accounts) {
    return <SectionError title={TITLE} what="Your Google and GitHub connections" onRetry={onChanged} />;
  }

  async function connect(provider: Provider) {
    const failed = connectFailedMessage(provider.name);
    setError(null);
    setPending(true);
    rememberConnecting(provider.id);
    try {
      // On success the browser leaves for the provider.
      const { error: failure } = await authClient.linkSocial({
        provider: provider.id,
        callbackURL: RETURN_PATH,
        errorCallbackURL: RETURN_PATH,
      });
      if (failure) setError(failed);
    } catch {
      setError(failed);
    } finally {
      setPending(false);
    }
  }

  /**
   * Whether disconnecting would leave neither a password nor a link to a configured provider; a passkey does not count.
   * The server decides: this only disables the button ahead of its refusal.
   */
  const isLastMethod = (accountId: string) =>
    !accounts.some(
      ({ id: other, providerId }) =>
        other !== accountId && (providerId === 'credential' || configured.some(({ id }) => id === providerId)),
    );
  const anyConnected = configured.some(({ id }) => accounts.some(({ providerId }) => providerId === id));

  function askToDisconnect(provider: Provider, accountId: string) {
    setDone(null);
    setDialogError(null);
    setTarget({ provider, accountId });
    setDialog('confirm');
  }

  async function disconnect({ provider, accountId }: NonNullable<typeof target>) {
    const failed = disconnectFailedMessage(provider.name);
    setDialogError(null);
    setPending(true);
    try {
      const { error: failure } = await authClient.unlinkAccount({ accountId });
      if (failure?.code === 'SESSION_NOT_FRESH') {
        setDialog('signInAgain');
        return;
      }
      if (failure?.code === 'LAST_SIGN_IN_METHOD') {
        // Another tab removed the other way in, so what the page shows is out of date.
        setDialogError(lastMethodMessage(provider.name));
        await onChanged();
        return;
      }
      // A link that is already gone is what the user asked for.
      if (failure && failure.code !== 'ACCOUNT_NOT_FOUND') {
        setDialogError(failed);
        return;
      }
      try {
        await onChanged();
      } catch {
        // The link is already gone; only the section is out of date until the next visit.
      }
      // Closed in the same render that ends `pending`: the closing dialog gives focus back to the row's button, which
      // cannot take it while disabled.
      setPending(false);
      setDialog(null);
      setDone(`${provider.name} was disconnected.`);
    } catch {
      setDialogError(failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle ref={heading} role="heading" aria-level={2} tabIndex={-1} className="text-lg">
          {TITLE}
        </CardTitle>
        <CardDescription className="max-w-prose">Sign in without typing your password.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul aria-label="Providers" className="divide-y">
          {configured.map((provider) => {
            const link = accounts.find((account) => account.providerId === provider.id);
            const last = !demo && link !== undefined && isLastMethod(link.id);
            const reasonId = demo ? `${id}-disconnect-refusal` : last ? `${id}-${provider.id}-last` : undefined;
            return (
              <li
                key={provider.id}
                aria-labelledby={`${id}-${provider.id}`}
                className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
              >
                <div className="grid min-w-0 gap-1">
                  <span id={`${id}-${provider.id}`} className="font-medium">
                    {provider.name}
                  </span>
                  <span className="text-caption text-muted-foreground wrap-anywhere">
                    {link ? `Connected as ${email}` : 'Not connected'}
                  </span>
                  {last && <Refusal id={`${id}-${provider.id}-last`}>{lastMethodMessage(provider.name)}</Refusal>}
                </div>
                {link ? (
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Disconnect ${provider.name}`}
                    aria-describedby={reasonId}
                    disabled={pending || demo || last}
                    onClick={() => askToDisconnect(provider, link.id)}
                  >
                    Disconnect
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Connect ${provider.name}`}
                    aria-describedby={demo ? `${id}-refusal` : undefined}
                    disabled={pending || demo}
                    onClick={() => void connect(provider)}
                  >
                    Connect
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {demo && <Refusal id={`${id}-refusal`}>{DEMO_REFUSAL.connectProvider}</Refusal>}
        {demo && anyConnected && <Refusal id={`${id}-disconnect-refusal`}>{DEMO_REFUSAL.disconnectProvider}</Refusal>}
        <FormError message={error} />
        {/* Always mounted, so a screen reader announces the text when it appears. */}
        <p role="status" className={done ? 'text-sm text-muted-foreground' : 'sr-only'}>
          {done}
        </p>
      </CardContent>

      {target && (
        <>
          <ConfirmDialog
            open={dialog === 'confirm'}
            title={`Disconnect ${target.provider.name}?`}
            confirmLabel="Disconnect"
            pending={pending}
            error={dialogError}
            returnFocus={heading}
            onCancel={() => setDialog(null)}
            onConfirm={() => void disconnect(target)}
          >
            <p>
              You won't be able to sign in with this {target.provider.name} account any more. You can connect it again
              at any time.
            </p>
          </ConfirmDialog>
          <SignInAgainDialog
            open={dialog === 'signInAgain'}
            onClose={() => setDialog(null)}
            title={`Sign in again to disconnect ${target.provider.name}`}
            description={`Disconnecting ${target.provider.name} needs a sign-in from the last 24 hours. Sign in again and you will come back to this page.`}
            onSignInAgain={onSignInAgain}
          />
        </>
      )}
    </Card>
  );
}
