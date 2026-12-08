import { beforeEach, describe, expect, it } from 'vitest';

import type { AuthConfig, EmailMessage } from '../src';
import { client, PASSWORD, resetAuthTables } from './passkey-client';
import { GITHUB, signInWithGitHub } from './social-client';

const APP = 'https://app.example.com';
const email = 'ada@example.com';

/** A client whose mail lands in `sent`; `callbackOf` reads where the link of the latest mail leads afterwards. */
function mailing(overrides: Partial<AuthConfig> = {}) {
  const sent: EmailMessage[] = [];
  const pending: Promise<unknown>[] = [];
  const auth = client({
    ...overrides,
    email: { send: async (message) => void sent.push(message) },
    waitUntil: (promise) => void pending.push(promise),
  });
  const callbackOf = async () => {
    await Promise.all(pending);
    return new URL(sent.at(-1)!.text.match(/https?:\/\/[^\s\]]+/)![0]).searchParams.get('callbackURL');
  };
  return { ...auth, sent, callbackOf };
}

beforeEach(resetAuthTables);

describe('the link of a password reset mail', () => {
  it.each([
    ['the form the web app sends', `${APP}/reset-password`, `${APP}/reset-password`],
    ['the same as a path', '/reset-password', '/reset-password'],
  ])('keeps %s', async (_, redirectTo, expected) => {
    const { call, signUp, callbackOf } = mailing();
    await signUp();
    await call('/request-password-reset', { body: { email, redirectTo } });
    expect(await callbackOf()).toBe(expected);
  });

  it('keeps the reset page of a listed origin', async () => {
    const preview = 'https://preview.example.com';
    const { call, signUp, callbackOf } = mailing({ trustedOrigins: [preview] });
    await signUp();
    await call('/request-password-reset', { body: { email, redirectTo: `${preview}/reset-password` } });
    expect(await callbackOf()).toBe(`${preview}/reset-password`);
  });

  it.each([
    ['another path', '/some/other/words'],
    ['an added query', `${APP}/reset-password?note=some+words`],
    ['an added fragment', '/reset-password#some-words'],
    ['text before the host', 'https://some-words@app.example.com/reset-password'],
    ['a very long value', `/reset-password?x=${'a'.repeat(5000)}`],
    ['no value', undefined],
  ])('leads to the reset page of the app after %s', async (_, redirectTo) => {
    const { call, signUp, callbackOf } = mailing();
    await signUp();
    await call('/request-password-reset', { body: { email, redirectTo } });
    expect(await callbackOf()).toBe(`${APP}/reset-password`);
  });
});

/** The shape the login form sends. */
const verification = (path: string) => `/login?verified=1&redirect=${encodeURIComponent(path)}`;

const ID = '0123456789abcdef0123456789abcdef';

/** Every endpoint of email and password sign-in that sends a verification mail. */
const SENDERS = [
  [
    'sign-up',
    async ({ call }: ReturnType<typeof mailing>, callbackURL?: string) =>
      call('/sign-up/email', { body: { email, password: PASSWORD, name: 'Ada', callbackURL } }),
  ],
  [
    'sign-in before verifying',
    async ({ call, signUp }: ReturnType<typeof mailing>, callbackURL?: string) => {
      await signUp();
      return call('/sign-in/email', { body: { email, password: PASSWORD, callbackURL } });
    },
  ],
  [
    'asking for the mail again',
    async ({ call, signUp }: ReturnType<typeof mailing>, callbackURL?: string) => {
      await signUp();
      return call('/send-verification-email', { body: { email, callbackURL } });
    },
  ],
] as const;

describe.each(SENDERS)('the link of a verification mail sent on %s', (_, send) => {
  const mailedAfter = async (callbackURL?: string) => {
    const mail = mailing();
    await send(mail, callbackURL);
    return mail.callbackOf();
  };

  it('keeps the form the web app sends', async () => {
    expect(await mailedAfter(verification('/accounts'))).toBe(verification('/accounts'));
  });

  it('replaces any other value with the default', async () => {
    expect(await mailedAfter('/some/other/words')).toBe(verification('/accounts'));
  });
});

describe('what the link of a verification mail keeps', () => {
  const mailedAfter = async (callbackURL?: string) => {
    const mail = mailing();
    await mail.call('/sign-up/email', { body: { email, password: PASSWORD, name: 'Ada', callbackURL } });
    return mail.callbackOf();
  };

  it.each([
    '/dashboard',
    '/settings/sign-in',
    '/accounts?add=true',
    '/budget?month=2026-02',
    `/dashboard?month=2026-02&months=12&account=${ID}`,
    // As the router writes it: a string that reads as another JSON value is quoted.
    `/transactions?accountId=${ID}&from=2026-01-01&to=2026-01-31&type=expense&minAmount=%2210.50%22&trashed=true`,
    `/transactions?categoryId=${ID}&tagId=${ID}&payeeId=${ID}&isPlanned=false&maxAmount=100`,
  ])('the deep link %s', async (path) => {
    expect(await mailedAfter(verification(path))).toBe(verification(path));
  });

  it.each([
    ['free search text', `/transactions?q=some+words&type=income`, '/transactions?type=income'],
    ['an unknown parameter', '/accounts?note=some-words', '/accounts'],
    ['words in place of an id', '/transactions?accountId=some-words', '/transactions'],
    ['words in place of a month', '/budget?month=some-words', '/budget'],
    ['a fragment', '/goals#some-words', '/goals'],
    ['a trailing slash', '/goals/', '/goals'],
    ['an unknown page', '/some-words', '/accounts'],
    ['a path below a page', '/accounts/some-words', '/accounts'],
    ['another site', '//other.example.net/accounts', '/accounts'],
    ['a very long query', `/transactions?${'type=income&'.repeat(200)}`, '/accounts'],
  ])('drops %s', async (_, asked, kept) => {
    expect(await mailedAfter(verification(asked))).toBe(verification(kept));
  });

  it.each([
    ['a parameter of its own', `${verification('/accounts')}&note=some-words`],
    ['no redirect', '/login?verified=1&note=some-words'],
    ['an absolute address', `${APP}${verification('/accounts')}`],
    ['a broken escape', '/login?verified=1&redirect=%'],
  ])('takes the default for %s', async (_, callbackURL) => {
    expect(await mailedAfter(callbackURL)).toBe(verification('/accounts'));
  });

  it('is the home page when the request named none', async () => {
    expect(await mailedAfter(undefined)).toBe('/');
  });
});

describe('the link of a verification mail sent on social sign-up', () => {
  const mailedAfter = async (callbackURL: string) => {
    const mail = mailing({ github: GITHUB });
    await signInWithGitHub(mail.call, { name: 'Ada', callbackURL });
    return mail.callbackOf();
  };

  it('keeps the page the sign-in screen sends', async () => {
    expect(await mailedAfter('/accounts')).toBe('/accounts');
  });

  it('drops free text from it', async () => {
    expect(await mailedAfter('/transactions?q=some+words')).toBe('/transactions');
    await resetAuthTables();
    expect(await mailedAfter('/some-words')).toBe(verification('/accounts'));
  });
});
