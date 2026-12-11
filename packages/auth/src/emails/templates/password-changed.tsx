import { ActionEmail } from '../action-email';
import type { SecurityNoticeProps } from '../security-notice';
import { utcTime } from '../utc-time';

export const passwordChangedSubject = 'Your password was changed';

export function PasswordChanged({ at, url, logoUrl }: SecurityNoticeProps) {
  return (
    <ActionEmail
      url={url}
      logoUrl={logoUrl}
      copy={{
        preview: 'The password of your account was changed.',
        heading: 'Your password was changed',
        intro: `The password of your money-tracker.online account was changed on ${utcTime(at)}.`,
        button: 'Review how you sign in',
        ignore:
          'If you did not change it, reset your password with “Forgot your password?” on the sign-in screen. That signs out every session.',
      }}
    />
  );
}

/** Sample data for `pnpm email:dev`. */
PasswordChanged.PreviewProps = {
  at: new Date('2026-12-08T12:00:00Z'),
  url: 'https://app.example.com/settings/sign-in',
  logoUrl: '/static/email-mark.png',
} satisfies SecurityNoticeProps;

export default PasswordChanged;
