import { ActionEmail } from '../action-email';

export const passkeyAddedSubject = 'A passkey was added to your account';

export interface PasskeyAddedProps {
  name?: string;
  /** The name the passkey was stored under, if it has one. */
  passkeyName?: string | null;
  addedAt: Date;
  /** The web app's Sign-in page. */
  url: string;
  logoUrl: string;
}

/** The mail does not know the reader's time zone, so it states the one it shows. */
const addedAtFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' });

export function PasskeyAdded({ name, passkeyName, addedAt, url, logoUrl }: PasskeyAddedProps) {
  const passkey = passkeyName ? `The passkey "${passkeyName}"` : 'A passkey';
  return (
    <ActionEmail
      name={name}
      url={url}
      logoUrl={logoUrl}
      copy={{
        preview: 'A new passkey can now sign in to your account.',
        heading: 'A passkey was added',
        intro: `${passkey} was added to your money-tracker.online account on ${addedAtFormat.format(addedAt)} UTC.`,
        button: 'Review your passkeys',
        ignore: 'If you did not add it, remove it on the Sign-in page and reset your password.',
      }}
    />
  );
}

/** Sample data for `pnpm email:dev`. */
PasskeyAdded.PreviewProps = {
  name: 'Ada',
  passkeyName: 'Chrome on Mac',
  addedAt: new Date('2026-12-08T12:00:00Z'),
  url: 'https://app.example.com/settings/sign-in',
  logoUrl: '/static/email-mark.png',
} satisfies PasskeyAddedProps;

export default PasskeyAdded;
