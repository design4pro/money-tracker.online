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

type Listed = Record<string, unknown> & { id: string; current: boolean };

describe('GET /session/list', () => {
  const list = async (auth: ReturnType<typeof client>, cookie: string) => {
    const res = await auth.call('/session/list', { cookie });
    expect(res.status).toBe(200);
    return res.json<Listed[]>();
  };

  it("lists the caller's sessions, marking the one that asks, without tokens or IP addresses", async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const other = cookiesOf(
      await auth.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
    );
    const caller = await sessionOf(auth, cookie);

    const sessions = await list(auth, cookie);

    expect(sessions.map((session) => session.id).sort()).toEqual((await sessionIdsOf(caller!.user.id)).sort());
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => session.current).map((session) => session.id)).toEqual([caller!.session.id]);
    for (const session of sessions) {
      expect(Object.keys(session).sort()).toEqual([
        'createdAt',
        'current',
        'expiresAt',
        'id',
        'updatedAt',
        'userAgent',
      ]);
    }
    const fromOther = await list(auth, other);
    expect(fromOther.filter((session) => session.current)).toHaveLength(1);
    expect(fromOther.find((session) => session.current)!.id).not.toBe(caller!.session.id);
  });

  it("works on a sign-in from 25 hours ago, and never lists another user's sessions", async () => {
    const auth = client();
    const cookie = await auth.signUp();
    await auth.signUp('grace@example.com');
    const caller = await sessionOf(auth, cookie);
    await env.DB.prepare('UPDATE session SET created_at = created_at - ? WHERE id = ?')
      .bind(25 * 60 * 60 * 1000, caller!.session.id)
      .run();

    expect((await list(auth, cookie)).map((session) => session.id)).toEqual([caller!.session.id]);
  });

  it('leaves out an expired session', async () => {
    const auth = client();
    const cookie = await auth.signUp();
    await auth.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } });
    const caller = await sessionOf(auth, cookie);
    await env.DB.prepare('UPDATE session SET expires_at = ? WHERE id <> ?')
      .bind(Date.now() - 1000, caller!.session.id)
      .run();

    expect((await list(auth, cookie)).map((session) => session.id)).toEqual([caller!.session.id]);
  });

  it('includes the current session even beyond the number of rows one read returns', async () => {
    const auth = client();
    const first = await auth.signUp();
    const caller = await sessionOf(auth, first);
    const { internalAdapter } = await createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP }).$context;
    for (let n = 0; n < 100; n++) await internalAdapter.createSession(caller!.user.id);
    const latest = cookiesOf(
      await auth.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
    );
    const asking = await sessionOf(auth, latest);

    const sessions = await list(auth, latest);

    expect(sessions.filter((session) => session.current).map((session) => session.id)).toEqual([asking!.session.id]);
  });

  it('works in a demo account', async () => {
    const auth = client(DEMO);
    const demo = createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP, ...DEMO });
    const cookie = cookiesOf(await demo.api.startDemo({ asResponse: true }));
    const caller = await sessionOf(auth, cookie);

    expect(await list(auth, cookie)).toMatchObject([{ id: caller!.session.id, current: true }]);
  });

  it('refuses a visitor who is not signed in', async () => {
    expect((await client().call('/session/list')).status).toBe(401);
  });
});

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
