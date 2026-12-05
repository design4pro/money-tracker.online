import { createFileRoute } from '@tanstack/react-router';
import { ForgotPasswordForm } from '~/components/password-reset-forms';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';

export const Route = createFileRoute('/forgot-password')({
  head: () => ({ meta: [{ title: 'Reset password - money-tracker.online' }] }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  useMarkHydrated();
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <ForgotPasswordForm />
    </main>
  );
}
