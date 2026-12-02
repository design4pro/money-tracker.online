import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { LoginForm } from '~/components/login-form';
import { Logo } from '~/components/logo';
import { loginNotice, type LoginSearch } from '~/lib/login-notice';
import { safeRedirectPath } from '~/lib/safe-redirect';
import { getAuthFeaturesFn, getSessionFn } from '~/server/api';

/** The router parses `?verified=1` as the number 1, so a flag is read from either form. */
const flag = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined);

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    verified: flag(search.verified),
    reset: flag(search.reset),
    error: typeof search.error === 'string' ? search.error : undefined,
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
  const search = Route.useSearch();
  const target = search.redirect;
  const features = Route.useLoaderData();
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 px-4">
      <Logo className="h-8" />
      <LoginForm
        features={features}
        initialNotice={loginNotice(search)}
        callbackURL={safeRedirectPath(target)}
        onSuccess={async () => {
          await router.invalidate();
          await router.navigate({ to: safeRedirectPath(target) });
        }}
      />
    </main>
  );
}
