import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { createAuth, type AuthConfig } from '../src';
import { APP, client, PASSWORD, resetAuthTables } from './passkey-client';
import { GITHUB } from './social-client';

beforeEach(resetAuthTables);

const GOOGLE: AuthConfig['google'] = { clientId: 'google-id', clientSecret: 'google-secret' };

describe.each([
  { deployment: 'no provider', config: {}, providers: [] },
  { deployment: 'Google and GitHub', config: { google: GOOGLE, github: GITHUB }, providers: ['google', 'github'] },
  { deployment: 'GitHub only', config: { github: GITHUB }, providers: ['github'] },
])('signInMethods with $deployment configured', ({ config, providers }) => {
  it('is registered with the configured providers', () => {
    const auth = createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP, ...config });
    const plugin = auth.options.plugins.find((candidate) => candidate.id === 'sign-in-methods');

    expect(plugin).toHaveProperty('options.providers', new Set(providers));
  });

  it('leaves sign-up, sign-in, the session and the account list working', async () => {
    const { call, signUp } = client(config);
    const cookie = await signUp();

    const session = await call('/get-session', { cookie });
    expect(await session.json()).toMatchObject({ user: { email: 'ada@example.com' } });

    const accounts = await call('/list-accounts', { cookie });
    expect(await accounts.json()).toMatchObject([{ providerId: 'credential' }]);

    const signIn = await call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } });
    expect(signIn.status).toBe(200);
  });
});
