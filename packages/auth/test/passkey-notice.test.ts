import { beforeEach, describe, expect, it } from 'vitest';

import type { EmailMessage } from '../src';
import { client, resetAuthTables } from './passkey-client';

beforeEach(resetAuthTables);

/** A signed-in user of an instance with mail on, and the mail sent after the sign in. */
async function withMail() {
  const sent: EmailMessage[] = [];
  const pending: Promise<unknown>[] = [];
  const instance = client({
    email: { send: async (message) => void sent.push(message) },
    waitUntil: (promise) => void pending.push(promise),
  });
  const cookie = await instance.signUpVerified();
  await Promise.all(pending);
  sent.length = 0;
  const mailed = async () => {
    await Promise.all(pending);
    return sent;
  };
  return { ...instance, cookie, mailed };
}

describe('the added-passkey notice', () => {
  it('mails the user once for a stored passkey', async () => {
    const { addPasskey, cookie, mailed } = await withMail();
    expect((await addPasskey(cookie, { name: 'Safari on iPhone' })).status).toBe(200);

    expect(await mailed()).toMatchObject([{ to: 'ada@example.com', subject: 'A passkey was added to your account' }]);
    expect((await mailed())[0]!.text).toContain('Safari on iPhone');
    expect((await mailed())[0]!.text).toContain('https://app.example.com/settings/sign-in');
  });

  it('stores the passkey and mails nothing without a mail sender', async () => {
    const pending: Promise<unknown>[] = [];
    const { signUp, addPasskey } = client({ waitUntil: (promise) => void pending.push(promise) });

    expect((await addPasskey(await signUp())).status).toBe(200);
    expect(pending).toEqual([]);
  });

  it('mails nothing when the registration is refused', async () => {
    const { addPasskey, cookie, mailed } = await withMail();
    expect((await addPasskey(cookie, { userVerified: false })).status).toBe(400);

    expect(await mailed()).toEqual([]);
  });

  it('mails nothing when a passkey is renamed or removed', async () => {
    const { call, addPasskey, cookie, mailed } = await withMail();
    const { id } = await (await addPasskey(cookie)).json<{ id: string }>();
    (await mailed()).length = 0;

    await call('/passkey/update-passkey', { cookie, body: { id, name: 'Old laptop' } });
    await call('/passkey/delete-passkey', { cookie, body: { id } });

    expect(await mailed()).toEqual([]);
  });
});
