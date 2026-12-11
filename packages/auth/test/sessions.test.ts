import type { AuthContext } from 'better-auth';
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

  // Better Auth reads 100 rows at most unless told otherwise.
  it('lists every unexpired session of a user who has more than 100, current first, then by last activity', async () => {
    const auth = client();
    const first = await auth.signUp();
    await auth.signUp('grace@example.com');
    const caller = await sessionOf(auth, first);
    const { internalAdapter } = await createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP }).$context;
    const added: string[] = [];
    for (let n = 0; n < 120; n++) added.push((await internalAdapter.createSession(caller!.user.id)).id);
    const latest = cookiesOf(
      await auth.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
    );
    const asking = await sessionOf(auth, latest);
    // Each added session was active a second after the one before it, and the first sign-in before all of them. The
    // one that asks is older still, so only being the current one can put it first.
    const start = Date.now() - 60 * 60 * 1000;
    const activeAt = (id: string, at: number) =>
      env.DB.prepare('UPDATE session SET updated_at = ? WHERE id = ?').bind(at, id);
    await env.DB.batch([
      activeAt(asking!.session.id, start - 2000),
      activeAt(caller!.session.id, start - 1000),
      ...added.map((id, n) => activeAt(id, start + n * 1000)),
    ]);

    const sessions = await list(auth, latest);

    expect(sessions.map((session) => session.id)).toEqual([
      asking!.session.id,
      ...[...added].reverse(),
      caller!.session.id,
    ]);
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

// Better Auth's own list answers with every session's token, so it is off; `/session/list` is the app's list.
describe('GET /list-sessions', () => {
  it.each(['/list-sessions', '/list-sessions/', '/list-sessions//', '/list-sessions?x=1', '/list%2Dsessions'])(
    'answers 404 at %s to a signed-in caller',
    async (path) => {
      const auth = client();
      const cookie = await auth.signUp();

      expect((await auth.call(path, { cookie })).status).toBe(404);
    },
  );
});

describe('POST /session/revoke', () => {
  const signIn = async (auth: ReturnType<typeof client>) =>
    cookiesOf(await auth.call('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }));

  it('ends another session of the caller, and no other', async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const lost = await signIn(auth);
    const kept = await signIn(auth);
    const caller = await sessionOf(auth, cookie);
    const target = await sessionOf(auth, lost);

    const revoke = await auth.call('/session/revoke', { cookie, body: { id: target!.session.id } });
    expect(revoke.status).toBe(200);

    expect(await sessionIdsOf(caller!.user.id)).not.toContain(target!.session.id);
    expect(await sessionOf(auth, lost)).toBeNull();
    expect(await sessionOf(auth, cookie)).not.toBeNull();
    expect(await sessionOf(auth, kept)).not.toBeNull();
  });

  it("refuses the caller's own session with 400", async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const caller = await sessionOf(auth, cookie);

    const revoke = await auth.call('/session/revoke', { cookie, body: { id: caller!.session.id } });

    expect(revoke.status).toBe(400);
    expect(await sessionOf(auth, cookie)).not.toBeNull();
  });

  // The same answer for both, so it does not tell whether another user has a session with that id.
  it("answers 404 for another user's session id, which stays signed in, as for an unknown id", async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const stranger = await auth.signUp('grace@example.com');
    const theirs = await sessionOf(auth, stranger);

    const answers = [];
    for (const id of [theirs!.session.id, 'no-such-session']) {
      const res = await auth.call('/session/revoke', { cookie, body: { id } });
      answers.push({ status: res.status, body: await res.json() });
    }

    expect(answers[0]!.status).toBe(404);
    expect(answers[1]).toEqual(answers[0]);
    expect(await sessionOf(auth, stranger)).not.toBeNull();
  });

  it('refuses a body without a session id with 400, and ends nothing', async () => {
    const auth = client();
    const cookie = await auth.signUp();
    await signIn(auth);
    const caller = await sessionOf(auth, cookie);

    for (const body of [{}, { id: 7 }, { id: '' }]) {
      expect((await auth.call('/session/revoke', { cookie, body })).status).toBe(400);
    }
    expect(await sessionIdsOf(caller!.user.id)).toHaveLength(2);
  });

  it('works on a sign-in from 25 hours ago', async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const other = await signIn(auth);
    const target = await sessionOf(auth, other);
    await env.DB.prepare('UPDATE session SET created_at = created_at - ?')
      .bind(25 * 60 * 60 * 1000)
      .run();

    expect((await auth.call('/session/revoke', { cookie, body: { id: target!.session.id } })).status).toBe(200);
    expect(await sessionOf(auth, other)).toBeNull();
  });

  it('works in a demo account', async () => {
    const auth = client(DEMO);
    const demo = createAuth({ db: env.DB, secret: 'x'.repeat(40), baseURL: APP, ...DEMO });
    const cookie = cookiesOf(await demo.api.startDemo({ asResponse: true }));
    const caller = await sessionOf(auth, cookie);
    // A demo has no password to sign in with again, so the second session is created directly.
    const other = await (await demo.$context).internalAdapter.createSession(caller!.user.id);

    expect((await auth.call('/session/revoke', { cookie, body: { id: other.id } })).status).toBe(200);
    expect(await sessionIdsOf(caller!.user.id)).toEqual([caller!.session.id]);
  });

  it('refuses a visitor who is not signed in, and ends nothing', async () => {
    const auth = client();
    const cookie = await auth.signUp();
    const caller = await sessionOf(auth, cookie);

    expect((await auth.call('/session/revoke', { body: { id: caller!.session.id } })).status).toBe(401);
    expect(await sessionOf(auth, cookie)).not.toBeNull();
  });
});

describe('POST /revoke-other-sessions', () => {
  // This endpoint, `/session/revoke` and `/session/list` use the session table directly: a session delete hook would
  // not run, and a session kept in secondary storage or in the cookie cache would be missed.
  it('has no session delete hooks, secondary storage or cookie cache to bypass', async () => {
    const auth = createAuth({
      db: env.DB,
      secret: 'x'.repeat(40),
      baseURL: APP,
      email: { send: async () => {} },
      google: { clientId: 'id', clientSecret: 'secret' },
      github: { clientId: 'id', clientSecret: 'secret' },
      ...DEMO,
    });
    const context = (await auth.$context) as unknown as AuthContext;
    // A plugin's database hooks are not merged into the options, so each plugin is asked for its own.
    const fromPlugins = await Promise.all(
      (context.options.plugins ?? []).map(async (plugin) => {
        const init = await plugin.init?.(context);
        return init?.options?.databaseHooks;
      }),
    );

    for (const hooks of [context.options.databaseHooks, ...fromPlugins]) {
      expect(hooks?.session?.delete).toBeUndefined();
    }
    expect(context.options.secondaryStorage).toBeUndefined();
    expect(context.options.session?.cookieCache?.enabled).toBeFalsy();
  });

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
