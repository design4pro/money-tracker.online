import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { LoginForm } from '~/components/login-form';
import { Logo } from '~/components/logo';
import { safeRedirectPath } from '~/lib/safe-redirect';
import { getSessionFn } from '~/server/api';

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if (await getSessionFn()) throw redirect({ to: safeRedirectPath(search.redirect) });
  },
  head: () => ({ meta: [{ title: 'Sign in - money-tracker.online' }] }),
  component: LoginPage,
});

function LoginPage() {
  const router = useRouter();
  const { redirect: target } = Route.useSearch();
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 px-4">
      <Logo className="h-8" />
      <LoginForm
        onSuccess={async () => {
          await router.invalidate();
          await router.navigate({ to: safeRedirectPath(target) });
        }}
      />
    </main>
  );
}
