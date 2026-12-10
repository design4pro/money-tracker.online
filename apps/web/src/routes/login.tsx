import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { LoginForm, providerTimeoutMessage, verificationOutcome } from '~/components/login-form';
import { Logo } from '~/components/logo';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';
import { safeRedirectPath } from '~/lib/safe-redirect';
import { getAuthFeaturesFn, getSessionFn } from '~/server/api';

type LoginSearch = {
  redirect?: string;
  verified?: boolean;
  reset?: boolean;
  error?: string;
  /** The OAuth provider an `error` came from. */
  provider?: string;
  mode?: 'sign-up';
  /** `ended` after a demo ran out; the page says so. */
  demo?: 'ended';
};

const isFlag = (value: unknown) => value === 1 || value === '1' || value === true;

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    verified: isFlag(search.verified) ? true : undefined,
    reset: isFlag(search.reset) ? true : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
    provider: typeof search.provider === 'string' ? search.provider : undefined,
    mode: search.mode === 'sign-up' ? 'sign-up' : undefined,
    demo: search.demo === 'ended' ? 'ended' : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if (await getSessionFn()) throw redirect({ to: safeRedirectPath(search.redirect) });
  },
  // Unreadable features offer only what every deployment has: email and password.
  loader: async () => (await getAuthFeaturesFn()) ?? { emailVerification: false, google: false, github: false },
  head: () => ({ meta: [{ title: 'Sign in - money-tracker.online' }] }),
  component: LoginPage,
});

function LoginPage() {
  useMarkHydrated();
  const router = useRouter();
  const { redirect: target, verified, reset, error, provider, mode, demo } = Route.useSearch();
  // `reset` is set by the reset form after the new password is saved.
  const outcome = reset
    ? { notice: 'Your password was changed. Sign in with the new one.', error: null }
    : demo
      ? {
          notice: 'Your demo has ended and its sample data was removed. Sign in, or create an account of your own.',
          error: null,
        }
      : error === 'provider_timeout'
        ? { notice: null, error: providerTimeoutMessage(provider) }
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
          await router.invalidate({ sync: false });
          await router.navigate({ to: safeRedirectPath(target) });
        }}
      />
    </main>
  );
}
