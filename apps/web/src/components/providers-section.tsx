import { useEffect, useId, useState } from 'react';
import { FormError } from '~/components/form-error';
import { Refusal } from '~/components/refusal';
import { SectionError } from '~/components/section-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { authClient } from '~/lib/auth-client';
import { connectFailedMessage, rememberConnecting, takeConnectError } from '~/lib/connect-error';
import { DEMO_REFUSAL } from '~/lib/demo';
import { PROVIDERS, type ProviderId } from '~/lib/providers';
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

/** Which of the configured providers the user can sign in with. Absent when none is configured. */
export function ProvidersSection({ features, accounts, email, demo, onChanged }: Props) {
  const id = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  async function connect(provider: { id: ProviderId; name: string }) {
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

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          {TITLE}
        </CardTitle>
        <CardDescription className="max-w-prose">Sign in without typing your password.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul aria-label="Providers" className="divide-y">
          {configured.map((provider) => {
            const connected = accounts.some((account) => account.providerId === provider.id);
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
                    {connected ? `Connected as ${email}` : 'Not connected'}
                  </span>
                </div>
                {!connected && (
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
        <FormError message={error} />
      </CardContent>
    </Card>
  );
}
