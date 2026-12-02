import { createFileRoute } from '@tanstack/react-router';
import { ForgotPasswordForm } from '~/components/password-reset-forms';

export const Route = createFileRoute('/forgot-password')({
  head: () => ({ meta: [{ title: 'Reset password - money-tracker.online' }] }),
  component: () => (
    <main id="main" className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <ForgotPasswordForm />
    </main>
  ),
});
