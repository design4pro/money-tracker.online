import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { LoginForm } from '~/components/login-form';
import { Logo } from '~/components/logo';
import { safeRedirectPath } from '~/lib/safe-redirect';
import { getAuthFeaturesFn, getSessionFn } from '~/server/api';

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if (await getSessionFn()) throw redirect({ to: safeRedirectPath(search.redirect) });
  },
  loader: () => getAuthFeaturesFn(),
  head: () => ({ meta: [{ title: 'Sign in - money-tracker.online' }] }),
  component: LoginPage,
});

function LoginPage() {
  const router = useRouter();
  const { redirect: target } = Route.useSearch();
  const features = Route.useLoaderData();
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 px-4">
      <Logo className="h-8" />
      <LoginForm
        features={features}
        callbackURL={safeRedirectPath(target)}
        onSuccess={async () => {
          await router.invalidate();
          await router.navigate({ to: safeRedirectPath(target) });
        }}
      />
    </main>
  );
}
