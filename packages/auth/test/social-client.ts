import { vi } from 'vitest';

import type { AuthConfig } from '../src';
import { cookiesOf, type client } from './passkey-client';

export const GITHUB: AuthConfig['github'] = { clientId: 'test-id', clientSecret: 'test-secret' };

/** The whole GitHub sign-in with the provider's answers stubbed; the address is not verified at GitHub. */
export async function signInWithGitHub(
  call: ReturnType<typeof client>['call'],
  profile: { name: unknown; callbackURL?: string },
) {
  const started = await call('/sign-in/social', { body: { provider: 'github', callbackURL: profile.callbackURL } });
  const { url } = await started.json<{ url: string }>();
  const state = new URL(url).searchParams.get('state')!;
  const provider = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const asked = new URL(input instanceof Request ? input.url : input);
    if (asked.pathname === '/login/oauth/access_token') {
      return Response.json({ access_token: 'test-token', token_type: 'bearer' });
    }
    if (asked.pathname === '/user') {
      return Response.json({ id: 1, login: 'ada', name: profile.name, email: 'ada@example.com' });
    }
    if (asked.pathname === '/user/emails') {
      return Response.json([{ email: 'ada@example.com', primary: true, verified: false }]);
    }
    throw new Error(`unexpected request to ${asked.host}`);
  });
  try {
    return await call(`/callback/github?code=test-code&state=${state}`, { cookie: cookiesOf(started) });
  } finally {
    provider.mockRestore();
  }
}
