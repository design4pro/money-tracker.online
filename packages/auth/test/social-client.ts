import { vi } from 'vitest';

import type { AuthConfig } from '../src';
import { cookiesOf, type client } from './passkey-client';

export const GITHUB: AuthConfig['github'] = { clientId: 'test-id', clientSecret: 'test-secret' };

/** The whole GitHub sign-in with the provider's answers stubbed; the address is unverified at GitHub unless `verified`. */
export async function signInWithGitHub(
  call: ReturnType<typeof client>['call'],
  profile: { name: unknown; callbackURL?: string; verified?: boolean },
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
      return Response.json([{ email: 'ada@example.com', primary: true, verified: profile.verified ?? false }]);
    }
    throw new Error(`unexpected request to ${asked.host}`);
  });
  try {
    return await call(`/callback/github?code=test-code&state=${state}`, { cookie: cookiesOf(started) });
  } finally {
    provider.mockRestore();
  }
}

/** What the stubbed GitHub answers. */
export interface GitHubAnswers {
  id?: number;
  email?: string;
  /** Whether GitHub has verified the address. */
  verified?: boolean;
  token?: () => Response | Promise<Response>;
}

/**
 * Connects GitHub to the signed-in user: starts the link, then answers the provider's callback. The address is
 * verified at GitHub unless the answers say otherwise.
 */
export async function connectGitHub(
  call: ReturnType<typeof client>['call'],
  cookie: string,
  answers: GitHubAnswers = {},
) {
  const {
    id = 1,
    email = 'ada@example.com',
    verified = true,
    token = () => Response.json({ access_token: 'test-token', token_type: 'bearer' }),
  } = answers;
  const started = await call('/link-social', {
    cookie,
    body: { provider: 'github', callbackURL: '/settings/sign-in', errorCallbackURL: '/settings/sign-in' },
  });
  const { url } = await started.json<{ url: string }>();
  const state = new URL(url).searchParams.get('state')!;
  const provider = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const asked = new URL(input instanceof Request ? input.url : input);
    if (asked.pathname === '/login/oauth/access_token') return token();
    if (asked.pathname === '/user') return Response.json({ id, login: 'ada', name: 'Ada', email });
    if (asked.pathname === '/user/emails') return Response.json([{ email, primary: true, verified }]);
    throw new Error(`unexpected request to ${asked.host}`);
  });
  try {
    return await call(`/callback/github?code=test-code&state=${state}`, {
      cookie: `${cookie}; ${cookiesOf(started)}`,
    });
  } finally {
    provider.mockRestore();
  }
}
