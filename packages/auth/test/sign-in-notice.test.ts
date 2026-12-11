import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthConfig, EmailMessage } from '../src';
import { client, PASSWORD, resetAuthTables } from './passkey-client';
import { connectGitHub, GITHUB, signInWithGitHub } from './social-client';

beforeEach(resetAuthTables);

const NEW_PASSWORD = 'staple battery horse';

/** A signed-in user of an instance with mail on, and the mail sent after the sign in. */
async function withMail(overrides: Partial<AuthConfig> = {}) {
  const sent: EmailMessage[] = [];
  const pending: Promise<unknown>[] = [];
  const instance = client({
    email: { send: async (message) => void sent.push(message) },
    waitUntil: (promise) => void pending.push(promise),
    ...overrides,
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

const changePassword = (
  { call }: ReturnType<typeof client>,
  cookie: string,
  { currentPassword = PASSWORD, revokeOtherSessions = false } = {},
) => call('/change-password', { cookie, body: { currentPassword, newPassword: NEW_PASSWORD, revokeOtherSessions } });

describe('the changed-password notice', () => {
  it.each([false, true])('is mailed once for a change (other sessions signed out: %s)', async (revokeOtherSessions) => {
    const auth = await withMail();

    expect((await changePassword(auth, auth.cookie, { revokeOtherSessions })).status).toBe(200);

    const sent = await auth.mailed();
    expect(sent).toMatchObject([{ to: 'ada@example.com', subject: 'Your password was changed' }]);
    expect(sent[0]!.text).toContain('https://app.example.com/settings/sign-in');
    expect(sent[0]!.text).not.toContain(NEW_PASSWORD);
  });

  it('is not mailed when the current password is wrong', async () => {
    const auth = await withMail();

    expect((await changePassword(auth, auth.cookie, { currentPassword: `not ${PASSWORD}` })).status).toBe(400);

    expect(await auth.mailed()).toEqual([]);
  });
});

/** A signed-in user without a password, as one who signed up with Google or GitHub is. */
async function withoutPassword() {
  const auth = await withMail();
  await env.DB.prepare("DELETE FROM account WHERE provider_id = 'credential'").run();
  const setPassword = (newPassword = NEW_PASSWORD) =>
    auth.call('/password/set', { cookie: auth.cookie, body: { newPassword } });
  return { ...auth, setPassword };
}

describe('the set-password notice', () => {
  it('is mailed once for a first password', async () => {
    const { setPassword, mailed } = await withoutPassword();

    expect((await setPassword()).status).toBe(200);

    const sent = await mailed();
    expect(sent).toMatchObject([{ to: 'ada@example.com', subject: 'A password was added to your account' }]);
    expect(sent[0]!.text).toContain('https://app.example.com/settings/sign-in');
    expect(sent[0]!.text).not.toContain(NEW_PASSWORD);
  });

  it('is not mailed again when a second password is refused', async () => {
    const { setPassword, mailed } = await withoutPassword();
    await setPassword();
    (await mailed()).length = 0;

    expect((await setPassword('another good password')).status).toBe(400);

    expect(await mailed()).toEqual([]);
  });

  it.each([
    ['the password is too short', async () => {}, 'seven77', 400],
    [
      'the sign-in is not recent',
      async () => void (await env.DB.prepare('UPDATE session SET created_at = 0').run()),
      NEW_PASSWORD,
      403,
    ],
  ])('is not mailed when %s', async (_, arrange, password, status) => {
    const { setPassword, mailed } = await withoutPassword();
    await arrange();

    expect((await setPassword(password)).status).toBe(status);

    expect(await mailed()).toEqual([]);
  });
});

const connected = { to: 'ada@example.com', subject: 'GitHub was connected to your account' };

describe('the connected-provider notice', () => {
  it('is mailed once for a connected account', async () => {
    const { call, cookie, mailed } = await withMail({ github: GITHUB });

    expect((await connectGitHub(call, cookie)).headers.get('location')).toBe('/settings/sign-in');

    const sent = await mailed();
    expect(sent).toMatchObject([connected]);
    expect(sent[0]!.text).toContain('https://app.example.com/settings/sign-in');
    expect(sent[0]!.text).not.toContain('test-token');
  });

  it('is not mailed again when the same account is connected again', async () => {
    const { call, cookie, mailed } = await withMail({ github: GITHUB });
    await connectGitHub(call, cookie);
    (await mailed()).length = 0;

    await connectGitHub(call, cookie);

    expect(await mailed()).toEqual([]);
  });

  it.each([
    ['the address differs', { email: 'grace@example.com' }],
    ['the address is unverified', { verified: false }],
    ['the provider refuses the code', { token: () => Response.json({ error: 'bad_code' }, { status: 400 }) }],
  ])('is not mailed when %s', async (_, answers) => {
    const { call, cookie, mailed } = await withMail({ github: GITHUB });

    expect((await connectGitHub(call, cookie, answers)).headers.get('location')).toContain('error=');

    expect(await mailed()).toEqual([]);
  });

  it('is mailed when signing in with the provider connects it to an existing user', async () => {
    const { call, mailed } = await withMail({ github: GITHUB });

    // Nobody is signed in: the callback of a sign-in links the account because the address matches.
    await signInWithGitHub(call, { name: 'Ada', verified: true });

    expect(await mailed()).toMatchObject([connected]);
  });

  it('is not mailed to someone who signs up with the provider', async () => {
    const sent: EmailMessage[] = [];
    const pending: Promise<unknown>[] = [];
    const { call } = client({
      github: GITHUB,
      email: { send: async (message) => void sent.push(message) },
      waitUntil: (promise) => void pending.push(promise),
    });

    await signInWithGitHub(call, { name: 'Ada' });
    await Promise.all(pending);

    expect(await env.DB.prepare('SELECT provider_id FROM account').first()).toEqual({ provider_id: 'github' });
    expect(sent.map(({ subject }) => subject)).not.toContain(connected.subject);
  });
});

/** Every event that sends a notice, each as a request that succeeds. */
const events: [string, (auth: ReturnType<typeof client>, cookie: string) => Promise<number>, number][] = [
  ['a password change', async (auth, cookie) => (await changePassword(auth, cookie)).status, 200],
  [
    'a first password',
    async ({ call }, cookie) => {
      await env.DB.prepare("DELETE FROM account WHERE provider_id = 'credential'").run();
      return (await call('/password/set', { cookie, body: { newPassword: NEW_PASSWORD } })).status;
    },
    200,
  ],
  ['a connected provider', async ({ call }, cookie) => (await connectGitHub(call, cookie)).status, 302],
];

describe.each(events)('%s', (_, act, status) => {
  it('sends nothing without a mail sender', async () => {
    const pending: Promise<unknown>[] = [];
    const auth = client({ github: GITHUB, waitUntil: (promise) => void pending.push(promise) });

    expect(await act(auth, await auth.signUp())).toBe(status);

    expect(pending).toEqual([]);
  });

  it('succeeds when the mail sender throws', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = false;
    const pending: Promise<unknown>[] = [];
    const auth = client({
      github: GITHUB,
      email: {
        send: async () => {
          if (broken) throw new Error('mail provider down');
        },
      },
      waitUntil: (promise) => void pending.push(promise),
    });
    const cookie = await auth.signUpVerified();
    broken = true;

    expect(await act(auth, cookie)).toBe(status);
    await Promise.all(pending);

    expect(logged).toHaveBeenCalledWith('email delivery failed', 'mail provider down');
    logged.mockRestore();
  });
});
