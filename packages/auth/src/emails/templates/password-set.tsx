import { ActionEmail } from '../action-email';
import type { SecurityNoticeProps } from '../security-notice';
import { utcTime } from '../utc-time';

export const passwordSetSubject = 'A password was added to your account';

export function PasswordSet({ at, url, logoUrl }: SecurityNoticeProps) {
  return (
    <ActionEmail
      url={url}
      logoUrl={logoUrl}
      copy={{
        preview: 'Your account can now be signed in to with a password.',
        heading: 'A password was added',
        intro: `A password was added to your money-tracker.online account on ${utcTime(at)}.`,
        button: 'Review how you sign in',
        ignore:
          'If you did not add it, reset your password with “Forgot your password?” on the sign-in screen. That signs out every session.',
      }}
    />
  );
}

/** Sample data for `pnpm email:dev`. */
PasswordSet.PreviewProps = {
  at: new Date('2026-12-08T12:00:00Z'),
  url: 'https://app.example.com/settings/sign-in',
  logoUrl: '/static/email-mark.png',
} satisfies SecurityNoticeProps;

export default PasswordSet;
