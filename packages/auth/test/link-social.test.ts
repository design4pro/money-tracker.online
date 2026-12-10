import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { client, resetAuthTables } from './passkey-client';
import { connectGitHub, GITHUB } from './social-client';

beforeEach(resetAuthTables);

/** Who each GitHub link belongs to. */
const githubLinks = async () =>
  (
    await env.DB.prepare(
      `SELECT user.email, account.account_id AS accountId FROM account
       JOIN user ON user.id = account.user_id WHERE account.provider_id = 'github'`,
    ).all()
  ).results;

describe('connecting GitHub to a signed-in user', () => {
  const { call, signUp } = client({ github: GITHUB });

  it('links an account with the same, verified address', async () => {
    const res = await connectGitHub(call, await signUp());

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/settings/sign-in');
    expect(await githubLinks()).toEqual([{ email: 'ada@example.com', accountId: '1' }]);
  });

  it('refuses an account that is already connected to another user', async () => {
    await connectGitHub(call, await signUp('ada@example.com'));

    const res = await connectGitHub(call, await signUp('grace@example.com'), { email: 'grace@example.com' });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(
      /^\/settings\/sign-in\?error=account_already_linked_to_different_user(&|$)/,
    );
    expect(await githubLinks()).toEqual([{ email: 'ada@example.com', accountId: '1' }]);
  });

  it.each([
    ['refuses the code', () => Response.json({ error: 'bad_verification_code' }, { status: 400 })],
    [
      'cannot be reached',
      () => {
        throw new TypeError('Network connection lost.');
      },
    ],
  ])('comes back with an error and links nothing when GitHub %s', async (_, token) => {
    const res = await connectGitHub(call, await signUp(), { token });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/^\/settings\/sign-in\?error=invalid_code(&|$)/);
    expect(await githubLinks()).toEqual([]);
  });
});
