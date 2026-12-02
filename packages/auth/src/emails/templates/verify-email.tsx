import { ActionEmail, type ActionEmailProps } from '../action-email';

export const verifyEmailSubject = 'Verify your email address';

export function VerifyEmail(props: ActionEmailProps) {
  return (
    <ActionEmail
      {...props}
      copy={{
        preview: 'Confirm your address to finish creating your account.',
        heading: 'Verify your email address',
        intro: 'Confirm that this address is yours to finish creating your money-tracker.online account.',
        button: 'Verify email',
        ignore: 'If you did not create an account, you can ignore this message. Nothing will happen.',
      }}
    />
  );
}

/** Sample data for `pnpm email:dev`. */
VerifyEmail.PreviewProps = {
  name: 'Ada',
  url: 'https://app.example.com/api/auth/verify-email/token',
  logoUrl: '/static/email-mark.png',
  expiresInMinutes: 60,
} satisfies ActionEmailProps;

export default VerifyEmail;
