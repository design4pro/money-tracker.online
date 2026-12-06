import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { LoginForm, verificationOutcome } from '~/components/login-form';
import { Logo } from '~/components/logo';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';
import { safeRedirectPath } from '~/lib/safe-redirect';
import { getAuthFeaturesFn, getSessionFn } from '~/server/api';

type LoginSearch = { redirect?: string; verified?: boolean; reset?: boolean; error?: string; mode?: 'sign-up' };

const isFlag = (value: unknown) => value === 1 || value === '1' || value === true;

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    verified: isFlag(search.verified) ? true : undefined,
    reset: isFlag(search.reset) ? true : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
    mode: search.mode === 'sign-up' ? 'sign-up' : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if (await getSessionFn()) throw redirect({ to: safeRedirectPath(search.redirect) });
  },
  loader: () => getAuthFeaturesFn(),
  head: () => ({ meta: [{ title: 'Sign in - money-tracker.online' }] }),
  component: LoginPage,
});

function LoginPage() {
  useMarkHydrated();
  const router = useRouter();
  const { redirect: target, verified, reset, error, mode } = Route.useSearch();
  // `reset` is set by the reset form after the new password is saved.
  const outcome = reset
    ? { notice: 'Your password was changed. Sign in with the new one.', error: null }
    : verificationOutcome(verified, error);
  const features = Route.useLoaderData();
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 px-4">
      <Logo className="h-8" />
      <LoginForm
        features={features}
        callbackURL={safeRedirectPath(target)}
        initialNotice={outcome.notice}
        initialError={outcome.error}
        initialMode={mode}
        onSuccess={async () => {
          await router.invalidate();
          await router.navigate({ to: safeRedirectPath(target) });
        }}
      />
    </main>
  );
}
