import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { EmailMessage } from '../src';
import { client, cookiesOf, PASSWORD, resetAuthTables } from './passkey-client';

beforeEach(resetAuthTables);

describe('resetting a password', () => {
  it('signs out every session of that user', async () => {
    const sent: EmailMessage[] = [];
    const pending: Promise<unknown>[] = [];
    const { call, signUp } = client({
      email: { send: async (message) => void sent.push(message) },
      waitUntil: (promise) => void pending.push(promise),
    });
    await signUp();
    await env.DB.prepare('UPDATE user SET email_verified = 1').run();
    const signIn = () => call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } });
    const sessions = [cookiesOf(await signIn()), cookiesOf(await signIn())];

    // The verification mail of the sign up is on its way too; only the reset mail is read below.
    await Promise.all(pending);
    sent.length = 0;
    await call('/request-password-reset', { body: { email: 'ada@example.com', redirectTo: '/reset-password' } });
    await Promise.all(pending);
    const token = /reset-password\/([^?\s\]]+)/.exec(sent[0]!.text)![1]!;
    expect((await call('/reset-password', { body: { token, newPassword: 'another horse battery' } })).status).toBe(200);

    for (const cookie of sessions) {
      expect(await (await call('/get-session', { cookie })).json()).toBeNull();
    }
  });
});
