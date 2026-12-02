import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { ResetPasswordForm } from '~/components/password-reset-forms';

export const Route = createFileRoute('/reset-password')({
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === 'string' ? search.token : undefined,
  }),
  head: () => ({ meta: [{ title: 'New password - money-tracker.online' }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <ResetPasswordForm token={token} onDone={() => navigate({ to: '/login', search: { reset: true } })} />
    </main>
  );
}
