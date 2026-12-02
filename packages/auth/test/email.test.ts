import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authFeatures, createAuth, createResendSender, senderFromEnv, type EmailMessage } from '../src';

const baseURL = 'https://api.example.com';

/** An auth instance whose mail lands in `outbox`; `settle` waits for the background deliveries. */
function withOutbox() {
  const outbox: EmailMessage[] = [];
  const pending: Promise<unknown>[] = [];
  const auth = createAuth({
    db: env.DB,
    secret: 'x'.repeat(40),
    baseURL,
    trustedOrigins: ['https://app.example.com'],
    email: { send: async (message) => void outbox.push(message) },
    waitUntil: (promise) => void pending.push(promise),
  });
  const call = (path: string, body?: unknown, method = 'POST') =>
    auth.handler(
      new Request(`${baseURL}/api/auth${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: 'https://app.example.com' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  return { auth, outbox, call, settle: () => Promise.all(pending) };
}

const credentials = { email: 'ada@example.com', password: 'correct horse battery' };
const linkIn = (message: EmailMessage) => message.text.match(/https?:\/\/\S+/)![0];

beforeEach(async () => {
  await env.DB.batch(
    ['categories', 'session', 'account', 'verification', 'user'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
});

describe('email verification and password reset', () => {
  it('sends a verification mail on sign-up and refuses sign-in until the link is used', async () => {
    const { call, outbox, settle } = withOutbox();
    await call('/sign-up/email', { ...credentials, name: 'Ada' });
    await settle();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: 'ada@example.com', subject: 'Verify your email address' });

    const blocked = await call('/sign-in/email', credentials);
    expect(blocked.status).toBe(403);
    await settle();

    const verified = await call(
      new URL(linkIn(outbox[0]!)).pathname.replace('/api/auth', '') + new URL(linkIn(outbox[0]!)).search,
      undefined,
      'GET',
    );
    expect(verified.status).toBeLessThan(400);
    expect(verified.headers.get('location')).toBe('/login?verified=1');
    expect((await call('/sign-in/email', credentials)).status).toBe(200);
  });

  it('lands every verification link on the sign-in page, whatever callback the client sent', async () => {
    const { call, outbox, settle } = withOutbox();
    await call('/sign-up/email', { ...credentials, name: 'Ada', callbackURL: '/accounts' });
    await settle();
    expect(new URL(linkIn(outbox[0]!)).searchParams.get('callbackURL')).toBe('/login?verified=1');
  });

  it('redirects a tampered verification link to the sign-in page with an error code', async () => {
    const { call } = withOutbox();
    const res = await call('/verify-email?token=nope&callbackURL=%2Flogin%3Fverified%3D1', undefined, 'GET');
    expect(res.headers.get('location')).toBe('/login?verified=1&error=INVALID_TOKEN');
  });

  it('mails a reset link and accepts the new password once', async () => {
    const { call, outbox, settle } = withOutbox();
    await call('/sign-up/email', { ...credentials, name: 'Ada' });
    await settle();
    const verifyUrl = new URL(linkIn(outbox[0]!));
    await call(verifyUrl.pathname.replace('/api/auth', '') + verifyUrl.search, undefined, 'GET');

    const asked = await call('/request-password-reset', {
      email: credentials.email,
      redirectTo: 'https://app.example.com/reset-password',
    });
    expect(asked.status).toBe(200);
    await settle();
    const reset = outbox.find((m) => m.subject === 'Reset your password')!;
    const token = new URL(linkIn(reset)).pathname.split('/').pop()!;

    const changed = await call('/reset-password', { newPassword: 'a brand new password', token });
    expect(changed.status).toBe(200);
    expect((await call('/sign-in/email', { ...credentials, password: 'a brand new password' })).status).toBe(200);
    expect(
      (await call('/reset-password', { newPassword: 'another password again', token })).status,
    ).toBeGreaterThanOrEqual(400);
  });

  it('does not let a failing provider break the request', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pending: Promise<unknown>[] = [];
    const auth = createAuth({
      db: env.DB,
      secret: 'x'.repeat(40),
      baseURL,
      trustedOrigins: ['https://app.example.com'],
      email: { send: () => Promise.reject(new Error('boom')) },
      waitUntil: (promise) => void pending.push(promise),
    });
    const res = await auth.handler(
      new Request(`${baseURL}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://app.example.com' },
        body: JSON.stringify({ ...credentials, name: 'Ada' }),
      }),
    );
    await Promise.all(pending);
    expect(res.status).toBe(200);
    expect(error).toHaveBeenCalledWith('email delivery failed', 'boom');
    error.mockRestore();
  });
});

describe('Resend sender and feature flags', () => {
  it('posts the message to Resend with the key, and reports only the status on failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const sender = createResendSender({ apiKey: 're_test', from: 'App <no-reply@example.com>', fetch: fetchMock });
    await sender.send({ to: 'ada@example.com', subject: 'Hi', text: 'Body' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body)).toEqual({
      from: 'App <no-reply@example.com>',
      to: ['ada@example.com'],
      subject: 'Hi',
      text: 'Body',
    });

    fetchMock.mockResolvedValue(new Response('ada@example.com is invalid', { status: 422 }));
    await expect(sender.send({ to: 'ada@example.com', subject: 'Hi', text: 'Body' })).rejects.toThrow(
      'Resend rejected the message (422)',
    );
  });

  it('turns features on only when their secrets are set', () => {
    expect(senderFromEnv({})).toBeUndefined();
    expect(senderFromEnv({ RESEND_API_KEY: 'k' })).toBeUndefined();
    expect(senderFromEnv({ RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.c' })).toBeDefined();
    expect(authFeatures({})).toEqual({ emailVerification: false, google: false, github: false });
    expect(authFeatures({ email: { send: async () => {} }, github: { clientId: 'i', clientSecret: 's' } })).toEqual({
      emailVerification: true,
      google: false,
      github: true,
    });
  });
});
