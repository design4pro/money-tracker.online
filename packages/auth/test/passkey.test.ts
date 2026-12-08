import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { APP, client, resetAuthTables } from './passkey-client';

const storedPasskeys = async () =>
  (await env.DB.prepare('SELECT id, name, user_id FROM passkey').all<{ id: string; name: string }>()).results;

beforeEach(resetAuthTables);

describe('adding a passkey', () => {
  it('asks the device for a discoverable, user-verifying passkey of the app host', async () => {
    const { call, signUp } = client();
    const offered = await call('/passkey/generate-register-options', { cookie: await signUp() });

    expect(offered.status).toBe(200);
    expect(await offered.json()).toMatchObject({
      rp: { id: 'app.example.com', name: 'money-tracker.online' },
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
  });

  it("files it on the device under the account's email, whatever the passkey is called", async () => {
    const { call, signUp } = client();
    // The browser client sends the passkey's name with this request too.
    const offered = await call('/passkey/generate-register-options?name=Chrome%20on%20Mac', { cookie: await signUp() });

    expect(await offered.json()).toMatchObject({ user: { name: 'ada@example.com', displayName: 'ada@example.com' } });
  });

  it('stores the passkey under its name', async () => {
    const { signUp, addPasskey } = client();
    const res = await addPasskey(await signUp(), { name: 'Safari on iPhone' });

    expect(res.status).toBe(200);
    expect(await storedPasskeys()).toMatchObject([{ name: 'Safari on iPhone' }]);
  });

  it('refuses a device that did not verify the user', async () => {
    const { signUp, addPasskey } = client();
    const res = await addPasskey(await signUp(), { userVerified: false });

    // 400 is the ceremony's own verification; the cross-site check of the `Origin` header would answer 403.
    expect(res.status).toBe(400);
    expect(await storedPasskeys()).toEqual([]);
  });

  it('accepts a page on an origin that TRUSTED_ORIGINS lists exactly, with the same relying party', async () => {
    const { signUp, addPasskey } = client({
      baseURL: 'http://localhost:5173',
      trustedOrigins: ['http://localhost:5173', 'http://localhost:6001'],
    });
    const res = await addPasskey(await signUp(), { origin: 'http://localhost:6001' });

    expect(res.status).toBe(200);
    expect(await storedPasskeys()).toHaveLength(1);
  });

  it('refuses a page whose origin only a wildcard trusted entry matches', async () => {
    const { signUp, addPasskey } = client({ trustedOrigins: [APP, 'https://*.app.example.com'] });
    const res = await addPasskey(await signUp(), { origin: 'https://evil.app.example.com' });

    // 400 is the ceremony's own verification; the cross-site check of the `Origin` header would answer 403.
    expect(res.status).toBe(400);
    expect(await storedPasskeys()).toEqual([]);
  });

  it('needs a sign-in from the last 24 hours, which renaming and removing do not', async () => {
    const { call, signUp, addPasskey } = client();
    const cookie = await signUp();
    await addPasskey(cookie);
    const id = (await storedPasskeys())[0]!.id;
    await env.DB.prepare('UPDATE session SET created_at = ?')
      .bind(Date.now() - 25 * 60 * 60 * 1000)
      .run();

    const refused = await call('/passkey/generate-register-options', { cookie });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });

    const renamed = await call('/passkey/update-passkey', { cookie, body: { id, name: 'Old laptop' } });
    expect(renamed.status).toBe(200);
    expect(await storedPasskeys()).toMatchObject([{ name: 'Old laptop' }]);
    expect((await call('/passkey/delete-passkey', { cookie, body: { id } })).status).toBe(200);
    expect(await storedPasskeys()).toEqual([]);
  });

  it('keeps the passkeys of one user out of reach of another', async () => {
    const { call, signUp, addPasskey } = client();
    await addPasskey(await signUp(), { name: 'Mine' });
    const id = (await storedPasskeys())[0]!.id;
    const other = await signUp('bob@example.com');

    expect((await call('/passkey/update-passkey', { cookie: other, body: { id, name: 'Theirs' } })).ok).toBe(false);
    expect((await call('/passkey/delete-passkey', { cookie: other, body: { id } })).ok).toBe(false);
    expect(await storedPasskeys()).toMatchObject([{ name: 'Mine' }]);
    expect(await (await call('/passkey/list-user-passkeys', { cookie: other })).json()).toEqual([]);
  });
});
