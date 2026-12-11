import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { createAuth } from '../src';
import { APP, client, cookiesOf, PASSWORD, resetAuthTables } from './passkey-client';

beforeEach(resetAuthTables);

const EMAIL = 'ada@example.com';
const NEW_PASSWORD = 'staple battery horse';

/** A signed-in user without a password, as one who signed up with Google or GitHub is. */
async function signedInWithoutPassword(auth: ReturnType<typeof client>) {
  const cookie = await auth.signUp(EMAIL);
  await env.DB.prepare("DELETE FROM account WHERE provider_id = 'credential'").run();
  return cookie;
}

describe('POST /password/set', () => {
  it('gives a user without a password one that signs them in', async () => {
    const auth = client();
    const cookie = await signedInWithoutPassword(auth);

    const set = await auth.call('/password/set', { cookie, body: { newPassword: NEW_PASSWORD } });
    expect(set.status).toBe(200);

    const accounts = await auth.call('/list-accounts', { cookie });
    expect(await accounts.json()).toMatchObject([{ providerId: 'credential' }]);

    const signIn = await auth.call('/sign-in/email', { body: { email: EMAIL, password: NEW_PASSWORD } });
    expect(signIn.status).toBe(200);
  });

  it('needs a sign-in from the last 24 hours', async () => {
    const auth = client();
    const cookie = await signedInWithoutPassword(auth);
    await env.DB.prepare('UPDATE session SET created_at = ?')
      .bind(Date.now() - 25 * 60 * 60 * 1000)
      .run();

    const refused = await auth.call('/password/set', { cookie, body: { newPassword: NEW_PASSWORD } });

    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });
    expect(await (await auth.call('/list-accounts', { cookie })).json()).toEqual([]);
  });

  it('refuses a second password', async () => {
    const auth = client();
    const cookie = await signedInWithoutPassword(auth);
    await auth.call('/password/set', { cookie, body: { newPassword: NEW_PASSWORD } });

    const again = await auth.call('/password/set', { cookie, body: { newPassword: 'another good password' } });
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ code: 'PASSWORD_ALREADY_SET' });
  });

  it('refuses a password shorter than sign-up takes', async () => {
    const auth = client();
    const cookie = await signedInWithoutPassword(auth);

    const short = await auth.call('/password/set', { cookie, body: { newPassword: 'seven77' } });
    expect(short.status).toBe(400);
    expect(await short.json()).toMatchObject({ code: 'PASSWORD_TOO_SHORT' });
  });

  it('needs a session', async () => {
    const set = await client().call('/password/set', { body: { newPassword: NEW_PASSWORD } });
    expect(set.status).toBe(401);
  });

  it('is refused in a demo account', async () => {
    const refused: string[] = [];
    const config = { demo: { remove: async () => {}, refused: (userId: string) => void refused.push(userId) } };
    const started = await createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP, ...config }).api.startDemo({
      asResponse: true,
    });

    const set = await client(config).call('/password/set', {
      cookie: cookiesOf(started),
      body: { newPassword: NEW_PASSWORD },
    });

    expect(set.status).toBe(403);
    expect(await set.json()).toMatchObject({ message: 'demo_restricted' });
    expect(refused).toHaveLength(1);
  });
});

describe('changing the password', () => {
  it('is refused with a wrong current password', async () => {
    const auth = client();
    const cookie = await auth.signUp(EMAIL);

    const change = await auth.call('/change-password', {
      cookie,
      body: { currentPassword: `not ${PASSWORD}`, newPassword: NEW_PASSWORD },
    });

    expect(change.status).toBe(400);
    expect(await change.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
  });

  it('can sign out every other session and keep the caller signed in', async () => {
    const auth = client();
    const cookie = await auth.signUp(EMAIL);
    const other = cookiesOf(await auth.call('/sign-in/email', { body: { email: EMAIL, password: PASSWORD } }));
    const sessionOf = async (sent: string) => (await auth.call('/get-session', { cookie: sent })).json();
    expect(await sessionOf(other)).toMatchObject({ user: { email: EMAIL } });

    const change = await auth.call('/change-password', {
      cookie,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true },
    });
    expect(change.status).toBe(200);

    // The caller's session is replaced: the response carries the cookie of the new one.
    expect(await sessionOf(cookiesOf(change))).toMatchObject({ user: { email: EMAIL } });
    expect(await sessionOf(other)).toBeNull();
  });
});
