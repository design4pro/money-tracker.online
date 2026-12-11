import { ActionEmail } from '../action-email';
import type { SecurityNoticeProps } from '../security-notice';
import { utcTime } from '../utc-time';

export interface ProviderConnectedProps extends SecurityNoticeProps {
  /** The provider's name as the app writes it. */
  provider: 'Google' | 'GitHub';
}

export const providerConnectedSubject = (provider: ProviderConnectedProps['provider']) =>
  `${provider} was connected to your account`;

export function ProviderConnected({ provider, at, url, logoUrl }: ProviderConnectedProps) {
  return (
    <ActionEmail
      url={url}
      logoUrl={logoUrl}
      copy={{
        preview: `A ${provider} account can now sign in to your account.`,
        heading: `${provider} was connected`,
        intro: `A ${provider} account was connected to your money-tracker.online account on ${utcTime(at)}.`,
        button: 'Review how you sign in',
        ignore: `If you did not connect it, reset your password with “Forgot your password?” on the sign-in screen, which signs out every session. Then disconnect ${provider} on the Sign-in page.`,
      }}
    />
  );
}

/** Sample data for `pnpm email:dev`. */
ProviderConnected.PreviewProps = {
  provider: 'GitHub',
  at: new Date('2026-12-08T12:00:00Z'),
  url: 'https://app.example.com/settings/sign-in',
  logoUrl: '/static/email-mark.png',
} satisfies ProviderConnectedProps;

export default ProviderConnected;
