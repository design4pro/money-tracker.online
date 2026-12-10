import { PasskeysPanel } from '~/components/passkeys-panel';
import { PasswordSection } from '~/components/password-section';
import { ProvidersSection } from '~/components/providers-section';
import { SectionError } from '~/components/section-error';
import { SessionsSection } from '~/components/sessions-section';
import { DEMO_REFUSAL } from '~/lib/demo';
import type { SignInSettings } from '~/lib/sign-in-settings';

interface Props extends SignInSettings {
  demo: boolean;
  /** Reloads the page's data. */
  onChanged: () => void | Promise<void>;
  /** Signs the user out and brings them back here after they sign in. */
  onSignInAgain: () => void | Promise<void>;
}

/** The sections of the Sign-in page, in order. Each one stands on its own data. */
export function SignInSections({ features, accounts, passkeys, demo, onChanged, onSignInAgain }: Props) {
  const shared = { demo, onChanged, onSignInAgain };
  return (
    <div className="grid gap-6">
      <PasswordSection accounts={accounts} {...shared} />
      <ProvidersSection features={features} accounts={accounts} {...shared} />
      {passkeys ? (
        <PasskeysPanel
          passkeys={passkeys}
          onChanged={onChanged}
          onSignInAgain={onSignInAgain}
          refusal={demo ? DEMO_REFUSAL.addPasskey : undefined}
        />
      ) : (
        <SectionError title="Passkeys" what="Your passkeys" onRetry={onChanged} />
      )}
      <SessionsSection />
    </div>
  );
}
