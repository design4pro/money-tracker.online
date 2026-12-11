import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { createAuth, type AuthConfig } from '../src';
import { APP, client, cookiesOf, resetAuthTables } from './passkey-client';
import { GITHUB } from './social-client';

beforeEach(resetAuthTables);

const GOOGLE: AuthConfig['google'] = { clientId: 'test-id', clientSecret: 'test-secret' };
const BOTH = { google: GOOGLE, github: GITHUB };

/** Adds a provider link to the only user, as its OAuth callback would store one; answers with the row's id. */
async function link(provider: 'google' | 'github') {
  const id = `${provider}-link`;
  await env.DB.prepare(
    `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
     SELECT ?, ?, ?, id, ?, ? FROM user`,
  )
    .bind(id, `${provider}-user`, provider, Date.now(), Date.now())
    .run();
  return id;
}

const removePassword = () => env.DB.prepare("DELETE FROM account WHERE provider_id = 'credential'").run();

const providers = async () =>
  (
    await env.DB.prepare('SELECT provider_id FROM account ORDER BY provider_id').all<{ provider_id: string }>()
  ).results.map((row) => row.provider_id);

describe('POST /unlink-account', () => {
  it('disconnects Google from a user who has a password', async () => {
    const { call, signUp } = client(BOTH);
    const cookie = await signUp();
    const google = await link('google');

    const res = await call('/unlink-account', { cookie, body: { accountId: google } });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true });
    expect(await providers()).toEqual(['credential']);
  });

  it('disconnects one provider from a user whose other way in is the other', async () => {
    const { call, signUp } = client(BOTH);
    const cookie = await signUp();
    await removePassword();
    const google = await link('google');
    await link('github');

    expect((await call('/unlink-account', { cookie, body: { accountId: google } })).status).toBe(200);
    expect(await providers()).toEqual(['github']);
  });

  it('keeps the only sign-in method, a passkey notwithstanding', async () => {
    const { call, signUp, addPasskey } = client(BOTH);
    const cookie = await signUp();
    expect((await addPasskey(cookie)).status).toBe(200);
    await removePassword();
    const google = await link('google');

    const res = await call('/unlink-account', { cookie, body: { accountId: google } });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'LAST_SIGN_IN_METHOD' });
    expect(await providers()).toEqual(['google']);
  });

  it('does not count a link to a provider this deployment has no keys for', async () => {
    const { call, signUp } = client({ google: GOOGLE });
    const cookie = await signUp();
    await removePassword();
    const google = await link('google');
    await link('github');

    const res = await call('/unlink-account', { cookie, body: { accountId: google } });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'LAST_SIGN_IN_METHOD' });
    expect(await providers()).toEqual(['github', 'google']);
  });

  it('removes a link to an unconfigured provider while a way in remains', async () => {
    const { call, signUp } = client({ google: GOOGLE });
    const cookie = await signUp();
    await removePassword();
    await link('google');
    const github = await link('github');

    expect((await call('/unlink-account', { cookie, body: { accountId: github } })).status).toBe(200);
    expect(await providers()).toEqual(['google']);
  });

  it('does not count a password row that holds no password', async () => {
    const { call, signUp } = client(BOTH);
    const cookie = await signUp();
    await env.DB.prepare("UPDATE account SET password = NULL WHERE provider_id = 'credential'").run();
    const google = await link('google');

    const res = await call('/unlink-account', { cookie, body: { accountId: google } });

    expect(await res.json()).toMatchObject({ code: 'LAST_SIGN_IN_METHOD' });
    expect(await providers()).toEqual(['credential', 'google']);
  });

  it.each([
    ['beside a provider', true],
    ['on its own', false],
  ])('never removes the password, %s', async (_, linked) => {
    const { call, signUp } = client(BOTH);
    const cookie = await signUp();
    if (linked) await link('google');
    const password = await env.DB.prepare("SELECT id FROM account WHERE provider_id = 'credential'").first<{
      id: string;
    }>();

    const res = await call('/unlink-account', { cookie, body: { accountId: password!.id } });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'PASSWORD_NOT_REMOVABLE' });
    expect(await providers()).toContain('credential');
  });

  it('leaves one way in when both providers are disconnected at the same moment', async () => {
    const { call, signUp } = client(BOTH);
    const cookie = await signUp();
    await removePassword();
    const ids = [await link('google'), await link('github')];

    const answers = await Promise.all(ids.map((accountId) => call('/unlink-account', { cookie, body: { accountId } })));

    expect(answers.map((res) => res.status).sort()).toEqual([200, 400]);
    expect(await answers.find((res) => res.status === 400)!.json()).toMatchObject({ code: 'LAST_SIGN_IN_METHOD' });
    expect(await providers()).toHaveLength(1);
  });

  it('does not find the link of another user', async () => {
    const { call, signUp } = client(BOTH);
    await signUp();
    const google = await link('google');
    const stranger = await signUp('grace@example.com');

    const res = await call('/unlink-account', { cookie: stranger, body: { accountId: google } });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    expect(await providers()).toContain('google');
  });

  it('needs a sign-in from the last 24 hours', async () => {
    const { call, signUp } = client(BOTH);
    const cookie = await signUp();
    const google = await link('google');
    await env.DB.prepare('UPDATE session SET created_at = ?')
      .bind(Date.now() - 25 * 60 * 60 * 1000)
      .run();

    const res = await call('/unlink-account', { cookie, body: { accountId: google } });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });
    expect(await providers()).toEqual(['credential', 'google']);
  });

  it('needs a session', async () => {
    expect((await client(BOTH).call('/unlink-account', { body: { accountId: 'any' } })).status).toBe(401);
  });

  it('is refused in a demo account', async () => {
    const config = { ...BOTH, demo: { remove: async () => {}, refused: () => {} } };
    const started = await createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP, ...config }).api.startDemo({
      asResponse: true,
    });

    const res = await client(config).call('/unlink-account', {
      cookie: cookiesOf(started),
      body: { accountId: 'any' },
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ message: 'demo_restricted' });
  });
});
