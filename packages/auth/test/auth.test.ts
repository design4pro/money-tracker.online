import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { createAuth } from '../src';

const baseURL = 'https://api.example.com';
const auth = () =>
  createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL, trustedOrigins: ['https://app.example.com'] });

const call = (path: string, init: RequestInit & { cookie?: string } = {}) => {
  const { cookie, ...rest } = init;
  return auth().handler(
    new Request(`${baseURL}/api/auth${path}`, {
      ...rest,
      headers: { 'content-type': 'application/json', origin: 'https://app.example.com', ...(cookie ? { cookie } : {}) },
    }),
  );
};

const signUp = (email = 'ada@example.com') =>
  call('/sign-up/email', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'correct horse battery', name: 'Ada' }),
  });

/** The `name=value` pairs of every cookie the response sets, ready to send back. */
const cookiesOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

beforeEach(async () => {
  await env.DB.batch(
    ['categories', 'session', 'account', 'verification', 'user'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
});

describe('Better Auth on D1', () => {
  it('gives a new user the starter categories, with subcategories pointing at their parent', async () => {
    const { user } = await (await signUp()).json<{ user: { id: string } }>();
    const rows = (
      await env.DB.prepare('SELECT key, parent_id, id FROM categories WHERE user_id = ?')
        .bind(user.id)
        .all<{ key: string; parent_id: string | null; id: string }>()
    ).results;
    expect(rows.map((r) => r.key)).toEqual(expect.arrayContaining(['food', 'groceries', 'other']));
    const food = rows.find((r) => r.key === 'food')!;
    expect(rows.find((r) => r.key === 'groceries')!.parent_id).toBe(food.id);
    expect(food.parent_id).toBeNull();
  });

  it('signs a user up and stores the user and a hashed password', async () => {
    const res = await signUp();
    expect(res.status).toBe(200);
    const body = await res.json<{ user: { id: string; email: string } }>();
    expect(body.user.email).toBe('ada@example.com');

    const credential = await env.DB.prepare('SELECT password FROM account WHERE user_id = ?')
      .bind(body.user.id)
      .first<{ password: string }>();
    expect(credential!.password).toBeTruthy();
    expect(credential!.password).not.toContain('correct horse battery');
  });

  it('returns the session for the cookie of a sign-in', async () => {
    await signUp();
    const signIn = await call('/sign-in/email', {
      method: 'POST',
      body: JSON.stringify({ email: 'ada@example.com', password: 'correct horse battery' }),
    });
    expect(signIn.status).toBe(200);

    const session = await auth().api.getSession({ headers: new Headers({ cookie: cookiesOf(signIn) }) });
    expect(session?.user.email).toBe('ada@example.com');
  });

  it('rejects a wrong password and a duplicate email', async () => {
    await signUp();
    const wrong = await call('/sign-in/email', {
      method: 'POST',
      body: JSON.stringify({ email: 'ada@example.com', password: 'nope nope nope nope' }),
    });
    expect(wrong.status).toBe(401);
    expect((await signUp()).status).toBeGreaterThanOrEqual(400);
  });

  it('has no session without a cookie, and none after sign-out', async () => {
    expect(await auth().api.getSession({ headers: new Headers() })).toBeNull();

    const signedUp = await signUp();
    const cookie = cookiesOf(signedUp);
    await call('/sign-out', { method: 'POST', cookie, body: '{}' });
    expect(await auth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  });
});
