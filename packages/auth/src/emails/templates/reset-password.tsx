import { ActionEmail, type ActionEmailProps } from '../action-email';

export const resetPasswordSubject = 'Reset your password';

export function ResetPassword(props: ActionEmailProps) {
  return (
    <ActionEmail
      {...props}
      copy={{
        preview: 'Choose a new password for your account.',
        heading: 'Reset your password',
        intro:
          'Someone asked to reset the password of your money-tracker.online account. Choose a new one to continue.',
        button: 'Choose a new password',
        ignore: 'If you did not ask for this, ignore this message. Your password stays the same.',
      }}
    />
  );
}

/** Sample data for `pnpm email:dev`. */
ResetPassword.PreviewProps = {
  name: 'Ada',
  url: 'https://app.example.com/api/auth/reset-password/token',
  logoUrl: '/static/email-mark.png',
  expiresInMinutes: 60,
} satisfies ActionEmailProps;

export default ResetPassword;
