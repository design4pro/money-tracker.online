import { createFileRoute, useRouter } from '@tanstack/react-router';
import { SignInSections } from '~/components/sign-in-sections';
import { authClient } from '~/lib/auth-client';
import { isDemoUser } from '~/lib/demo';
import { loadSignInSettings } from '~/lib/sign-in-settings';
import { getAuthFeaturesFn, listPasskeysFn, listSignInAccountsFn, listSignInSessionsFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/sign-in')({
  loader: () =>
    loadSignInSettings({
      features: getAuthFeaturesFn,
      accounts: listSignInAccountsFn,
      passkeys: listPasskeysFn,
      sessions: listSignInSessionsFn,
    }),
  head: () => ({ meta: [{ title: 'Sign-in - Settings - money-tracker.online' }] }),
  component: SignInPage,
});

function SignInPage() {
  const settings = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Sign-in</h1>
      <SignInSections
        {...settings}
        email={user.email}
        demo={isDemoUser(user)}
        onChanged={() => router.invalidate({ sync: true })}
        onSignInAgain={async () => {
          await authClient.signOut();
          await router.invalidate({ sync: false });
          await router.navigate({ to: '/login', search: { redirect: '/settings/sign-in' } });
        }}
      />
    </>
  );
}
