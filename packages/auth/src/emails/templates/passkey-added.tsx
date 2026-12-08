import { ActionEmail } from '../action-email';

export const passkeyAddedSubject = 'A passkey was added to your account';

/**
 * No account name: whoever holds a session can rewrite it to any length, and this mail warns the owner about such a
 * session. The greeting is therefore the nameless one.
 */
export interface PasskeyAddedProps {
  /** The name the passkey was stored under, if it has one. */
  passkeyName?: string | null;
  addedAt: Date;
  /** The web app's Sign-in page. */
  url: string;
  logoUrl: string;
}

/** The mail does not know the reader's time zone, so it states the one it shows. */
const addedAtFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' });

/** The most of a passkey name the mail prints, so a long one does not push the warning away. */
const NAME_LIMIT = 60;

/**
 * The passkey name as the mail prints it. Whoever holds a session chooses it, so it stays on one line, is cut short, and
 * has its dots and `:/` spaced out, which keeps a mail client from turning it into a link.
 */
function printable(passkeyName: string) {
  const line = passkeyName
    .normalize('NFKC')
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ')
    .trim()
    .replace(/[.。](?=\p{L})|:(?=\/)/gu, '$& ');
  const characters = [...line];
  return characters.length > NAME_LIMIT ? `${characters.slice(0, NAME_LIMIT - 1).join('')}…` : line;
}

export function PasskeyAdded({ passkeyName, addedAt, url, logoUrl }: PasskeyAddedProps) {
  const shownName = printable(passkeyName ?? '');
  return (
    <ActionEmail
      url={url}
      logoUrl={logoUrl}
      copy={{
        preview: 'A new passkey can now sign in to your account.',
        heading: 'A passkey was added',
        intro: `A passkey was added to your money-tracker.online account on ${addedAtFormat.format(addedAt)} UTC.`,
        detail: shownName ? `Passkey name: ${shownName}` : undefined,
        button: 'Review your passkeys',
        ignore: 'If you did not add it, remove it on the Sign-in page and reset your password.',
      }}
    />
  );
}

/** Sample data for `pnpm email:dev`. */
PasskeyAdded.PreviewProps = {
  passkeyName: 'Chrome on Mac',
  addedAt: new Date('2026-12-08T12:00:00Z'),
  url: 'https://app.example.com/settings/sign-in',
  logoUrl: '/static/email-mark.png',
} satisfies PasskeyAddedProps;

export default PasskeyAdded;
