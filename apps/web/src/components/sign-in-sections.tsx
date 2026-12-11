import { PasskeysPanel } from '~/components/passkeys-panel';
import { PasswordSection } from '~/components/password-section';
import { ProvidersSection } from '~/components/providers-section';
import { SectionError } from '~/components/section-error';
import { SessionsSection } from '~/components/sessions-section';
import { DEMO_REFUSAL } from '~/lib/demo';
import type { SignInSectionProps, SignInSettings } from '~/lib/sign-in-settings';

type Props = SignInSettings &
  SignInSectionProps & {
    /** The user's address, which a connected provider account shares. */
    email: string;
  };

/** The sections of the Sign-in page, in order. Each one stands on its own data. */
export function SignInSections({
  features,
  accounts,
  passkeys,
  sessions,
  email,
  demo,
  onChanged,
  onSignInAgain,
}: Props) {
  const shared = { demo, onChanged, onSignInAgain };
  return (
    <div className="grid gap-6">
      <PasswordSection accounts={accounts} {...shared} />
      <ProvidersSection features={features} accounts={accounts} email={email} {...shared} />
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
      {sessions ? (
        <SessionsSection sessions={sessions} onChanged={onChanged} />
      ) : (
        <SectionError title="Where you're signed in" what="Your sessions" onRetry={onChanged} />
      )}
    </div>
  );
}
