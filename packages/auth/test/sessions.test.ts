import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { createAuth } from '../src';
import { APP, client, cookiesOf, PASSWORD, resetAuthTables } from './passkey-client';

beforeEach(resetAuthTables);

const DEMO = { demo: { remove: async () => {}, refused: () => {} } };

/** The user a cookie is signed in as, with the id of its session; `null` when it is signed in no more. */
async function sessionOf(auth: ReturnType<typeof client>, cookie: string) {
  const res = await auth.call('/get-session', { cookie });
  return res.json<{ session: { id: string }; user: { id: string } } | null>();
}

const sessionIdsOf = async (userId: string) =>
  (await env.DB.prepare('SELECT id FROM session WHERE user_id = ?').bind(userId).all<{ id: string }>()).results.map(
    (row) => row.id,
  );

describe('POST /revoke-other-sessions', () => {
  it("keeps only the caller's session, and leaves other users signed in", async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const signIn = () => auth.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } });
    const others = [cookiesOf(await signIn()), cookiesOf(await signIn())];
    const stranger = await auth.signUp('grace@example.com');
    const caller = await sessionOf(auth, cookie);

    const revoke = await auth.call('/revoke-other-sessions', { cookie, body: {} });
    expect(revoke.status).toBe(200);

    expect(await sessionIdsOf(caller!.user.id)).toEqual([caller!.session.id]);
    expect(await sessionOf(auth, cookie)).not.toBeNull();
    for (const other of others) expect(await sessionOf(auth, other)).toBeNull();
    expect((await auth.call('/revoke-other-sessions', { cookie: others[0], body: {} })).status).toBe(401);
    expect(await sessionOf(auth, stranger)).not.toBeNull();
  });

  // Better Auth reads 100 rows at most unless told otherwise.
  it('ends every other session of a user who has more than 100', async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const stranger = await auth.signUp('grace@example.com');
    const caller = await sessionOf(auth, cookie);
    const { internalAdapter } = await createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP }).$context;
    for (let i = 0; i < 120; i++) await internalAdapter.createSession(caller!.user.id);
    expect(await sessionIdsOf(caller!.user.id)).toHaveLength(121);

    const revoke = await auth.call('/revoke-other-sessions', { cookie, body: {} });
    expect(revoke.status).toBe(200);

    expect(await sessionIdsOf(caller!.user.id)).toEqual([caller!.session.id]);
    expect(await sessionOf(auth, cookie)).not.toBeNull();
    expect(await sessionOf(auth, stranger)).not.toBeNull();
  });

  it("keeps only the caller's session in a demo account", async () => {
    const auth = client(DEMO);
    const demo = createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP, ...DEMO });
    const cookie = cookiesOf(await demo.api.startDemo({ asResponse: true }));
    const caller = await sessionOf(auth, cookie);
    // A demo has no password to sign in with again, so the second session is created directly.
    await (await demo.$context).internalAdapter.createSession(caller!.user.id);
    expect(await sessionIdsOf(caller!.user.id)).toHaveLength(2);

    const revoke = await auth.call('/revoke-other-sessions', { cookie, body: {} });
    expect(revoke.status).toBe(200);

    expect(await sessionIdsOf(caller!.user.id)).toEqual([caller!.session.id]);
    expect(await sessionOf(auth, cookie)).not.toBeNull();
  });
});
