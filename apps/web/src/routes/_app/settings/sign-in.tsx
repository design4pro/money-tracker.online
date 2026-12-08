import { createFileRoute, useRouter } from '@tanstack/react-router';
import { PasskeysPanel } from '~/components/passkeys-panel';
import { PageDataError } from '~/components/route-status';
import { authClient } from '~/lib/auth-client';
import { DEMO_REFUSAL, isDemoUser } from '~/lib/demo';
import { listPasskeysFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/sign-in')({
  loader: async () => ({ passkeys: await listPasskeysFn() }),
  head: () => ({ meta: [{ title: 'Sign-in - Settings - money-tracker.online' }] }),
  component: SignInPage,
});

function SignInPage() {
  const { passkeys } = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Sign-in</h1>
      {passkeys ? (
        <PasskeysPanel
          passkeys={passkeys}
          onChanged={() => router.invalidate({ sync: true })}
          onSignInAgain={async () => {
            await authClient.signOut();
            await router.invalidate({ sync: false });
            await router.navigate({ to: '/login', search: { redirect: '/settings/sign-in' } });
          }}
          refusal={isDemoUser(user) ? DEMO_REFUSAL.addPasskey : undefined}
        />
      ) : (
        <PageDataError what="Your passkeys" />
      )}
    </>
  );
}
