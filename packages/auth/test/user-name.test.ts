import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { client, cookiesOf, PASSWORD, resetAuthTables } from './passkey-client';
import { GITHUB, signInWithGitHub } from './social-client';

const email = 'ada@example.com';
const storedName = async () => (await env.DB.prepare('SELECT name FROM user').first<{ name: string }>())?.name;
const refusal = { code: 'NAME_TOO_LONG', message: 'A name has at most 100 characters.' };

beforeEach(resetAuthTables);

describe('the length of a user name', () => {
  const { call, signUp } = client();
  const signUpAs = (name: string) => call('/sign-up/email', { body: { email, password: PASSWORD, name } });

  it('allows 100 characters at sign-up', async () => {
    expect((await signUpAs('a'.repeat(100))).status).toBe(200);
    expect(await storedName()).toBe('a'.repeat(100));
  });

  it('refuses 101 characters at sign-up', async () => {
    const res = await signUpAs('a'.repeat(101));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject(refusal);
    expect(await storedName()).toBeUndefined();
  });

  it('refuses 101 characters, or a name that is not text, on update', async () => {
    const cookie = await signUp();
    const update = (name: unknown) => call('/update-user', { body: { name }, cookie });

    const res = await update('a'.repeat(101));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject(refusal);
    expect((await update(['a'.repeat(101)])).status).toBe(400);
    expect(await storedName()).toBe('Ada');
    expect((await update('Ada Lovelace')).status).toBe(200);
  });

  it('leaves a user with a longer name able to sign in', async () => {
    await signUp();
    await env.DB.prepare('UPDATE user SET name = ?').bind('a'.repeat(300)).run();
    const signIn = await call('/sign-in/email', { body: { email, password: PASSWORD } });
    expect(signIn.status).toBe(200);
    const session = await call('/get-session', { cookie: cookiesOf(signIn) });
    expect((await session.json<{ user: { name: string } }>()).user.name).toBe('a'.repeat(300));
  });

  it.each([
    ['at 100 characters', 'a'.repeat(300), 'a'.repeat(100)],
    ['without splitting a character in two', `${'a'.repeat(99)}😀`, 'a'.repeat(99)],
  ])('cuts the name of a social sign-up %s', async (_, name, kept) => {
    const social = client({ github: GITHUB });
    const res = await signInWithGitHub(social.call, { name });
    expect(res.status).toBe(302);
    expect(await storedName()).toBe(kept);
  });

  it.each([
    ['a number', 42],
    ['a list', ['a'.repeat(300)]],
  ])('stores no name when a social provider sends %s', async (_, name) => {
    const social = client({ github: GITHUB });
    const res = await signInWithGitHub(social.call, { name });
    expect(res.status).toBe(302);
    expect(await storedName()).toBe('');
  });
});
