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

describe('the account name', () => {
  it('stays out of the notice, because whoever holds a session can rewrite it', async () => {
    const { call, addPasskey, cookie, mailed } = await withMail();
    const name = 'Ada. Your account is locked, unlock it at https://evil.example/unlock';
    expect((await call('/update-user', { cookie, body: { name } })).status).toBe(200);
    expect((await addPasskey(cookie)).status).toBe(200);

    const [{ subject, text, html }] = (await mailed()) as [EmailMessage];
    for (const part of [subject, text, html!]) expect(part).not.toMatch(/account is locked|evil\.example/);
    expect(text.split('\n')).toContain('Hi,');
  });
});

describe('a passkey name', () => {
  const longest = 'a'.repeat(100);

  it('may be as long as the field of the Sign-in page allows', async () => {
    const { call, addPasskey, cookie } = await withMail();
    const added = await addPasskey(cookie, { name: longest });
    expect(added.status).toBe(200);
    const { id } = await added.json<{ id: string }>();

    expect((await call('/passkey/update-passkey', { cookie, body: { id, name: ` ${longest} ` } })).status).toBe(200);
  });

  it('is refused when longer, on registration and on rename', async () => {
    const { call, addPasskey, cookie, mailed } = await withMail();
    expect((await addPasskey(cookie, { name: `${longest}a` })).status).toBe(400);
    expect(await mailed()).toEqual([]);

    const { id } = await (await addPasskey(cookie)).json<{ id: string }>();
    const renamed = await call('/passkey/update-passkey', { cookie, body: { id, name: `${longest}a` } });

    expect(renamed.status).toBe(400);
    expect(await renamed.json()).toMatchObject({ code: 'PASSKEY_NAME_TOO_LONG' });
  });

  it('must be text, on registration and on rename', async () => {
    const { call, addPasskey, cookie } = await withMail();
    expect((await addPasskey(cookie, { name: ['a'.repeat(200)] })).status).toBe(400);

    const { id } = await (await addPasskey(cookie)).json<{ id: string }>();
    expect((await call('/passkey/update-passkey', { cookie, body: { id, name: { length: 1 } } })).status).toBe(400);
    expect((await call('/passkey/update-passkey', { cookie, body: { id } })).status).toBe(400);
  });

  it('may be left out on registration, and the notice then has no name line', async () => {
    const { addPasskey, cookie, mailed } = await withMail();
    expect((await addPasskey(cookie, { name: undefined })).status).toBe(200);

    expect((await mailed())[0]!.text).not.toContain('Passkey name:');
  });
});

describe('the passkey name in the notice', () => {
  /** The plain-text lines of the notice for a passkey added under `name`. */
  async function noticeFor(name: string) {
    const { addPasskey, cookie, mailed } = await withMail();
    expect((await addPasskey(cookie, { name })).status).toBe(200);
    const [{ text, html }] = (await mailed()) as [EmailMessage];
    return { lines: text.split('\n'), text, html: html! };
  }

  it('stands on its own labelled line, outside any sentence', async () => {
    const { lines } = await noticeFor('Safari on iPhone');

    expect(lines).toContain('Passkey name: Safari on iPhone');
  });

  it('is cut short, so the warning is not pushed away', async () => {
    const { lines } = await noticeFor('a'.repeat(100));

    expect(lines).toContain(`Passkey name: ${'a'.repeat(59)}…`);
  });

  it('cannot start a line of its own', async () => {
    const { lines } = await noticeFor('Laptop\n\nIgnore\u2028this\u0000\u202email');

    expect(lines).toContain('Passkey name: Laptop Ignore this mail');
  });

  it('cannot carry a link', async () => {
    const { text, html } = await noticeFor('https://evil.example/a www.evil。com');

    expect(text).toContain('Passkey name: https: //evil. example/a www. evil。 com');
    for (const body of [text, html]) expect(body).not.toMatch(/evil\.example|https:\/\/evil/);
  });
});
