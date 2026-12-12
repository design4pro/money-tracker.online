import {
  createExecutionContext,
  createScheduledController,
  runDurableObjectAlarm,
  runInDurableObject,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import worker from '../src/index';
import { getDb } from '../src/lib/db';
import { DEMO_LIFETIME_MS, nextAlarmTime, sweepExpiredDemos } from '../src/lib/demo';
import { demoAddressKey, recordDemoStart } from '../src/lib/demo-limits';
import { storeRates } from '../src/lib/rates';
import { fetchWorker, finishChange, ORIGIN, resetDatabase, signUp } from './helpers';

const API = 'https://api.example.com';
const IP = '203.0.113.7';

const allow = { limit: async () => ({ success: true }) };

// Cloudflare's published test keys and the dummy token their test site key produces.
const SITE_KEY = '1x00000000000000000000AA';
const SECRET_KEY = '1x0000000000000000000000000000000AA';
const TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const DEMO_ON = { DEMO_ENABLED: 'true', TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET_KEY: SECRET_KEY };

/** A request to `/api/demo` with the demo switched on and the per-IP limiter open, unless a test says otherwise. */
async function demoRequest(init: RequestInit, bindings: object = {}) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(
    new Request(`${API}/api/demo`, init),
    { ...env, ...DEMO_ON, DEMO_LIMITER: allow, ...bindings } as never,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

/** `POST /api/demo` from the app, with a Turnstile token. */
const startDemo = (
  bindings: object = {},
  headers: Record<string, string> = {},
  payload = JSON.stringify({ token: TOKEN }),
) =>
  demoRequest(
    {
      method: 'POST',
      headers: { origin: ORIGIN, 'cf-connecting-ip': IP, 'content-type': 'application/json', ...headers },
      body: payload,
    },
    bindings,
  );

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

/** What a response refused with, with the cookies it set: none, for a refusal. */
const refusal = async (response: Response) => ({
  status: response.status,
  body: await response.json(),
  cookies: response.headers.getSetCookie(),
});
const refused = (status: number, error: string) => ({ status, body: { error }, cookies: [] });

const count = async (sql: string, ...params: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...params)
    .first<{ n: number }>())!.n;

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const realFetch = globalThis.fetch;
const passed = async () => Response.json({ success: true });

/** What Turnstile answers in the current test; no test calls Cloudflare. */
const siteverify = vi.fn<(init: RequestInit) => Promise<Response>>(passed);

/** `fetch` with siteverify answered by `siteverify`; any other URL goes to `other`. */
const withSiteverify =
  (other: typeof fetch): typeof fetch =>
  (input, init) =>
    input === SITEVERIFY ? siteverify(init!) : other(input, init);

beforeEach(async () => {
  siteverify.mockReset().mockImplementation(passed);
  vi.spyOn(globalThis, 'fetch').mockImplementation(withSiteverify(realFetch));
  await resetDatabase();
});

afterEach(() => vi.restoreAllMocks());

describe('POST /api/demo', () => {
  it('creates a signed-in demo account with sample data that expires in 4 hours', async () => {
    const before = Date.now();
    const response = await startDemo();
    expect(response.status).toBe(200);
    const { expiresAt } = await response.json<{ expiresAt: string }>();
    const expiry = Date.parse(expiresAt);
    expect(expiry).toBeGreaterThanOrEqual(before + DEMO_LIFETIME_MS);
    expect(expiry).toBeLessThanOrEqual(Date.now() + DEMO_LIFETIME_MS);

    const cookie = cookieOf(response);
    expect(cookie).toContain('better-auth.session_token=');
    // The session ends when the demo does, not after the usual 7 days, and so does the cookie.
    const stored = await env.DB.prepare('SELECT expires_at FROM session').first<{ expires_at: number }>();
    expect(stored!.expires_at).toBe(expiry);
    expect(response.headers.getSetCookie().join(';')).toContain(`Max-Age=${DEMO_LIFETIME_MS / 1000}`);
    const get = async <T>(path: string) => {
      const res = await fetchWorker(`${API}${path}`, { headers: { cookie, origin: ORIGIN } });
      expect(res.status, path).toBe(200);
      return res.json<T>();
    };

    const session = await get<{ user: { id: string; email: string; emailVerified: boolean; demoExpiresAt: string } }>(
      '/api/auth/get-session',
    );
    expect(session.user.email).toMatch(/^demo-[0-9a-f-]{36}@demo\.invalid$/);
    expect(session.user.emailVerified).toBe(true);
    expect(Date.parse(session.user.demoExpiresAt)).toBe(expiry);

    expect(await get<unknown[]>('/api/accounts')).toHaveLength(4);
  });

  it('answers 403 for a foreign or missing Origin, before the limiter, and creates and overwrites nothing', async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const post = (headers: Record<string, string>) =>
      demoRequest({ method: 'POST', headers: { 'cf-connecting-ip': IP, ...headers } }, { DEMO_LIMITER: { limit } });

    for (const headers of [{ origin: 'https://evil.example' }, {}] as Record<string, string>[]) {
      const response = await post(headers);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'forbidden_origin' });
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    expect(limit).not.toHaveBeenCalled();
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it('adds fixture quotes only before the oldest real one and never replaces a real quote', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const real = [
      { baseCode: 'EUR', quoteCode: 'USD', date: today, rate: '1.2345' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: today, rate: '4.5678' },
    ];
    await storeRates(getDb(env.DB), 'frankfurter', real);

    expect((await startDemo()).status).toBe(200);

    const stored = await env.DB.prepare(
      "SELECT quote_code, rate, provider, date FROM exchange_rates WHERE date = ? AND provider = 'frankfurter' ORDER BY quote_code",
    )
      .bind(today)
      .all<{ quote_code: string; rate: string }>();
    expect(stored.results.map((r) => [r.quote_code, r.rate])).toEqual([
      ['PLN', '4.5678'],
      ['USD', '1.2345'],
    ]);
    expect(await count("SELECT COUNT(*) AS n FROM exchange_rates WHERE provider = 'sample' AND date >= ?", today)).toBe(
      0,
    );
    expect(await count("SELECT COUNT(*) AS n FROM exchange_rates WHERE provider = 'sample'")).toBeGreaterThan(30);
  });

  it('prices a backdated write with the fixture quotes for the demo only, never for another user', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await storeRates(getDb(env.DB), 'frankfurter', [
      { baseCode: 'EUR', quoteCode: 'USD', date: today, rate: '1.2' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: today, rate: '4.5' },
    ]);
    const demo = await demoUser();
    const alice = await signUp('alice@example.com');
    const base = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    expect(base.status).toBeLessThan(300);
    const account = (
      await alice.json('/api/accounts', { body: { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' } })
    ).body;
    const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const expense = (accountId: string) => ({ accountId, type: 'expense', amount: '10', time: monthAgo });

    const refused = await alice.json('/api/transactions', { body: expense(account.id) });
    expect(refused.status).toBe(422);
    expect(refused.body.message).toMatch(/^no exchange rate EUR\/USD on or before \d{4}-\d{2}-\d{2}; send refAmount$/);
    expect((await alice.json(`/api/rates?base=EUR&quote=USD&date=${monthAgo.slice(0, 10)}`)).status).toBe(404);

    const accounts = (await (await demo.request('/api/accounts')).json()) as { id: string; currencyCode: string }[];
    const euro = accounts.find((a) => a.currencyCode === 'EUR')!;
    const allowed = await demo.request('/api/transactions', { method: 'POST', body: JSON.stringify(expense(euro.id)) });
    expect(allowed.status).toBe(201);
  });

  it('is not reachable through the public auth router', async () => {
    const response = await fetchWorker(`${API}/api/auth/demo/start`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(response.status).toBe(404);
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it('does not let a visitor set the demo flag when signing up', async () => {
    const response = await fetchWorker(`${API}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'eve@example.com',
        password: 'correct horse battery',
        name: 'Eve',
        demoExpiresAt: Date.now() + 1000,
      }),
    });
    // Better Auth refuses a field declared with `input: false`; either way nothing is stored.
    expect(response.status).toBe(400);
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it('refuses demoExpiresAt in Better Auth update-user and keeps the stored value', async () => {
    const demo = await demoUser();
    const response = await demo.request('/api/auth/update-user', {
      method: 'POST',
      body: JSON.stringify({ name: 'Renamed', demoExpiresAt: Date.now() + 365 * 24 * 3600 * 1000 }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    const row = await env.DB.prepare('SELECT demo_expires_at FROM user WHERE id = ?')
      .bind(demo.userId)
      .first<{ demo_expires_at: number }>();
    expect(row!.demo_expires_at).toBe(demo.expiresAt);
  });

  it('answers 404 unless DEMO_ENABLED is true, and creates nothing', async () => {
    for (const DEMO_ENABLED of [undefined, 'false', '']) {
      const response = await startDemo({ DEMO_ENABLED });
      expect(response.status).toBe(404);
    }
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it('answers 404 while either Turnstile key is missing, and creates nothing', async () => {
    for (const missing of ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY']) {
      const response = await startDemo({ [missing]: undefined });
      expect(response.status, missing).toBe(404);
      expect(await response.json(), missing).toEqual({ error: 'not_found' });
    }
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it('answers 429 once the visitor’s address is over the limit, keyed by IP, and creates nothing', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const response = await startDemo({ DEMO_LIMITER: { limit } });
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: 'rate_limited' });
    expect(limit).toHaveBeenCalledWith({ key: IP });
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it('answers 503 demo_capacity when the cap of live demos is reached, and creates nothing more', async () => {
    expect((await startDemo({ DEMO_MAX_LIVE: '2' })).status).toBe(200);
    expect((await startDemo({ DEMO_MAX_LIVE: '2' })).status).toBe(200);

    const full = await startDemo({ DEMO_MAX_LIVE: '2' });
    expect(full.status).toBe(503);
    expect(await full.json()).toEqual({ error: 'demo_capacity' });
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(2);
  });

  it('does not count normal users against the cap', async () => {
    await signUp('alice@example.com');
    expect((await startDemo({ DEMO_MAX_LIVE: '1' })).status).toBe(200);
  });

  it('leaves no user when seeding fails: answers 500 and removes the account through its ledger', async () => {
    const failing = new Proxy(env.LEDGER, {
      get(target, prop) {
        if (prop !== 'getByName') return (target as any)[prop];
        return (name: string) =>
          new Proxy(target.getByName(name), {
            get(stub, method) {
              if (method === 'startDemo') return async () => ({ ok: false, error: 'missing_rates' });
              return (...args: unknown[]) => (stub as any)[method](...args);
            },
          });
      },
    });

    const response = await startDemo({ LEDGER: failing });
    expect(response.status).toBe(500);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM session')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM categories')).toBe(0);
  });

  it('logs the seeding error even when removing the account fails too', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = {
      getByName: () => ({
        startDemo: async () => ({ ok: false, error: 'missing_rates' }),
        deleteAccount: async () => {
          throw new Error('removal failed');
        },
      }),
    };

    expect((await startDemo({ LEDGER: failing })).status).toBe(500);
    expect(error).toHaveBeenCalledWith(
      'demo seeding failed',
      expect.any(String),
      expect.objectContaining({ message: 'demo seeding failed: missing_rates' }),
    );
    error.mockRestore();
  });

  it('logs a started event with the user id and neither the email nor the address', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const response = await startDemo();
      const { user } = await (
        await fetchWorker(`${API}/api/auth/get-session`, { headers: { cookie: cookieOf(response), origin: ORIGIN } })
      ).json<{ user: { id: string } }>();
      const lines = log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('"demo"'));
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!)).toEqual({ msg: 'demo', event: 'started', userId: user.id });
      expect(lines[0]).not.toContain('demo.invalid');
      expect(lines[0]).not.toContain(IP);
    } finally {
      log.mockRestore();
    }
  });
});

describe('the Turnstile check of POST /api/demo', () => {
  it('sends siteverify the secret, the token and the visitor’s address', async () => {
    expect((await startDemo()).status).toBe(200);

    expect(siteverify).toHaveBeenCalledTimes(1);
    const [init] = siteverify.mock.calls[0]!;
    expect(init.method).toBe('POST');
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      secret: SECRET_KEY,
      response: TOKEN,
      remoteip: IP,
    });
  });

  it('refuses a missing or malformed token with 403 challenge_failed, without asking siteverify', async () => {
    for (const payload of ['', 'not json', 'null', '{}', '{"token":""}', '{"token":42}']) {
      expect(await refusal(await startDemo({}, {}, payload))).toEqual(refused(403, 'challenge_failed'));
      expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
    }
    expect(siteverify).not.toHaveBeenCalled();
  });

  it('refuses a token that siteverify does not pass with 403 challenge_failed', async () => {
    siteverify.mockImplementation(async () =>
      Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
    );
    expect(await refusal(await startDemo())).toEqual(refused(403, 'challenge_failed'));
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it.each([
    ['answers a non-200', async () => Response.json({ success: true }, { status: 500 })],
    ['cannot be reached', async () => Promise.reject(new TypeError('network error'))],
    ['answers an unreadable body', async () => new Response('<html>')],
    [
      'does not answer within 5 s',
      (init: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          init.signal!.addEventListener('abort', () => reject(init.signal!.reason)),
        ),
    ],
  ])('fails closed with 503 challenge_unavailable when siteverify %s', async (_case, answer) => {
    siteverify.mockImplementation(answer);
    expect(await refusal(await startDemo())).toEqual(refused(503, 'challenge_unavailable'));
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(0);
  });

  it('is not asked once the limiter has refused', async () => {
    const response = await startDemo({ DEMO_LIMITER: { limit: async () => ({ success: false }) } });
    expect(response.status).toBe(429);
    expect(siteverify).not.toHaveBeenCalled();
  });

  it('logs a refusal without the address or the token', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    siteverify.mockImplementation(async () => Response.json({ success: false }));
    await startDemo();
    siteverify.mockImplementation(async () => new Response(null, { status: 502 }));
    await startDemo();

    expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
      { msg: 'demo', event: 'challenge_failed' },
      { msg: 'demo', event: 'challenge_unavailable' },
    ]);
  });
});

describe('the daily limits of POST /api/demo', () => {
  const from = (ip: string, bindings: object = {}) => startDemo(bindings, { 'cf-connecting-ip': ip });
  const OTHER_IP = '198.51.100.9';

  it('answers 429 demo_address_daily_limit once the address has used its day, and lets another address start', async () => {
    const limits = { DEMO_ADDRESS_DAILY_LIMIT: '1' };
    expect((await from(IP, limits)).status).toBe(200);

    expect(await refusal(await from(IP, limits))).toEqual(refused(429, 'demo_address_daily_limit'));
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(1);
    expect((await from(OTHER_IP, limits)).status).toBe(200);
  });

  it('answers 503 demo_daily_limit once the day’s total is used up, whatever the address', async () => {
    const limits = { DEMO_DAILY_LIMIT: '1' };
    expect((await from(IP, limits)).status).toBe(200);

    expect(await refusal(await from(OTHER_IP, limits))).toEqual(refused(503, 'demo_daily_limit'));
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(1);
  });

  it('gives the last slot to one of two concurrent starts', async () => {
    const limits = { DEMO_DAILY_LIMIT: '1' };
    const responses = await Promise.all([from(IP, limits), from(OTHER_IP, limits)]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 503]);
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(1);
    expect(await count('SELECT SUM(starts) AS n FROM demo_start_count')).toBe(1);
  });

  it('keeps the slot of a start whose seeding fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = {
      getByName: () => ({
        startDemo: async () => ({ ok: false, error: 'missing_rates' }),
        deleteAccount: async () => {},
      }),
    };
    const limits = { DEMO_ADDRESS_DAILY_LIMIT: '1' };
    expect((await from(IP, { ...limits, LEDGER: broken })).status).toBe(500);

    expect(await refusal(await from(IP, limits))).toEqual(refused(429, 'demo_address_daily_limit'));
  });

  it('counts no start that an earlier check refused', async () => {
    siteverify.mockImplementation(async () => Response.json({ success: false }));
    await from(IP);
    siteverify.mockImplementation(passed);
    await from(IP, { DEMO_MAX_LIVE: '1' });
    expect((await from(IP, { DEMO_MAX_LIVE: '1' })).status).toBe(503);

    expect(await count('SELECT SUM(starts) AS n FROM demo_start_count')).toBe(1);
  });

  it('counts the addresses of one IPv6 /64 together, and another /64 apart', async () => {
    const limits = { DEMO_ADDRESS_DAILY_LIMIT: '1' };
    expect((await from('2001:db8:1:2::1', limits)).status).toBe(200);

    expect(await refusal(await from('2001:0DB8:0001:0002:ffff:ffff:ffff:ffff', limits))).toEqual(
      refused(429, 'demo_address_daily_limit'),
    );
    expect((await from('2001:db8:1:3::1', limits)).status).toBe(200);
  });

  it('keys the per-minute limiter by the same address, and sends siteverify the full one', async () => {
    const limit = vi.fn(async () => ({ success: true }));
    await from('2001:db8:1:2:3:4:5:6', { DEMO_LIMITER: { limit } });

    expect(limit).toHaveBeenCalledWith({ key: '2001:db8:1:2::/64' });
    const [init] = siteverify.mock.calls[0]!;
    expect((init.body as URLSearchParams).get('remoteip')).toBe('2001:db8:1:2:3:4:5:6');
  });

  it('stores a keyed hash of the address for the day, never the address', async () => {
    await from(IP);
    const { results } = await env.DB.prepare('SELECT day, address_hash, starts FROM demo_start_count').all();

    const day = new Date().toISOString().slice(0, 10);
    const dayKey = createHmac('sha256', env.BETTER_AUTH_SECRET).update(`demo-address:${day}`).digest();
    const hash = createHmac('sha256', dayKey).update(IP).digest('hex');
    expect(results).toEqual([{ day, address_hash: hash, starts: 1 }]);
  });

  it('logs a refusal without the address', async () => {
    await from(IP);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await from(IP, { DEMO_ADDRESS_DAILY_LIMIT: '1' });
    await from(OTHER_IP, { DEMO_DAILY_LIMIT: '1' });

    expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
      { msg: 'demo', event: 'demo_address_daily_limit' },
      { msg: 'demo', event: 'demo_daily_limit' },
    ]);
  });
});

describe('GET /api/demo', () => {
  it('answers the Turnstile site key while the demo is on', async () => {
    const response = await demoRequest({});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ siteKey: SITE_KEY });
  });

  it('answers 404 while the demo is off or a key is missing', async () => {
    for (const bindings of [
      { DEMO_ENABLED: 'false' },
      { TURNSTILE_SITE_KEY: undefined },
      { TURNSTILE_SECRET_KEY: undefined },
      { TURNSTILE_SECRET_KEY: '' },
    ]) {
      const response = await demoRequest({}, bindings);
      expect(response.status, JSON.stringify(bindings)).toBe(404);
      expect(await response.json()).toEqual({ error: 'not_found' });
    }
  });
});

describe('GET /api/auth-features', () => {
  it('offers the demo only while it is enabled', async () => {
    const get = (bindings: object) => {
      const ctx = createExecutionContext();
      return worker.fetch(
        new Request(`${API}/api/auth-features`, { headers: { origin: ORIGIN } }),
        { ...env, ...bindings } as never,
        ctx,
      );
    };
    for (const DEMO_ENABLED of [undefined, 'false']) {
      expect(await (await get({ ...DEMO_ON, DEMO_ENABLED })).json()).toMatchObject({ demo: false });
    }
    expect(await (await get({ ...DEMO_ON, TURNSTILE_SECRET_KEY: undefined })).json()).toMatchObject({ demo: false });
    expect(await (await get(DEMO_ON)).json()).toMatchObject({ demo: true });
  });
});

/** Row counts of every table that a user's data lives in; the other tables belong to no user. */
async function rowCounts(): Promise<Record<string, number>> {
  const shared = new Set(['currencies', 'exchange_rates', 'demo_start_count', 'd1_migrations']);
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
  ).all<{ name: string }>();
  const counts: Record<string, number> = {};
  for (const { name } of results.filter(({ name }) => !shared.has(name))) {
    counts[name] = await count(`SELECT COUNT(*) AS n FROM "${name}"`);
  }
  return counts;
}

/** Starts a demo and returns its client, id and expiry. */
async function demoUser() {
  const response = await startDemo();
  expect(response.status).toBe(200);
  const cookie = cookieOf(response);
  const { expiresAt } = await response.json<{ expiresAt: string }>();
  const row = await env.DB.prepare(
    'SELECT id FROM user WHERE demo_expires_at IS NOT NULL ORDER BY created_at DESC',
  ).first<{ id: string }>();
  const request = (path: string, init: RequestInit = {}) =>
    fetchWorker(`${API}${path}`, { ...init, headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' } });
  return { userId: row!.id, cookie, expiresAt: Date.parse(expiresAt), request, stub: env.LEDGER.getByName(row!.id) };
}

const body = (value: unknown) => JSON.stringify(value);

/** `env.LEDGER` whose `deleteAccount` rejects, for the account `failFor` or, without it, for every account. */
function brokenLedger(failFor?: string) {
  return new Proxy(env.LEDGER, {
    get(target, prop) {
      if (prop !== 'getByName') return (target as any)[prop];
      return (name: string) =>
        failFor === undefined || name === failFor
          ? { deleteAccount: async () => Promise.reject(new Error('boom')) }
          : target.getByName(name);
    },
  });
}

/** Moves the demo's expiry and the object's alarm, as if time had passed. */
const setExpiry = (stub: ReturnType<typeof env.LEDGER.getByName>, expiresAt: number) =>
  runInDurableObject(stub, async (_instance, state) => {
    await state.storage.put('demo', { expiresAt });
    await state.storage.setAlarm(expiresAt);
  });

/** An alarm set in the past fires on its own in the test runtime, so this runs it if it is still pending and waits. */
async function untilRemoved(stub: ReturnType<typeof env.LEDGER.getByName>, userId: string) {
  for (let attempt = 0; attempt < 200; attempt++) {
    // oxlint-disable-next-line mt/do-alarm-run-checked -- polls; a run the runtime started counts too
    await runDurableObjectAlarm(stub);
    if ((await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', userId)) === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the demo account was not removed');
}

const changeToEur = { method: 'PUT', body: JSON.stringify({ baseCurrencyCode: 'EUR', clearBudgetAmounts: true }) };

describe('demo removal by the LedgerDO alarm', () => {
  it('removes every D1 row of the user, the sessions, and the object storage and alarm', async () => {
    const { stub, userId } = await demoUser();
    // A demo cannot register a passkey; the row stands for any passkey of the removed user.
    await env.DB.prepare(
      "INSERT INTO passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('pk1', 'key', ?, 'cred', 0, 'singleDevice', 0)",
    )
      .bind(userId)
      .run();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO transaction_groups (id, user_id, name) VALUES ('demo-group', ?, 'Trip')").bind(
        userId,
      ),
      env.DB.prepare(
        "INSERT INTO transaction_group_items (transaction_id, group_id) SELECT id, 'demo-group' FROM transactions WHERE user_id = ? AND id NOT IN (SELECT transaction_id FROM transaction_group_items) LIMIT 2",
      ).bind(userId),
      env.DB.prepare(
        "INSERT INTO trackers (id, user_id, name, auto_add) VALUES ('demo-tracker', ?, 'Groceries', 1)",
      ).bind(userId),
      env.DB.prepare(
        "INSERT INTO tracker_categories (tracker_id, category_id) SELECT 'demo-tracker', id FROM categories WHERE user_id = ? LIMIT 1",
      ).bind(userId),
      env.DB.prepare(
        "INSERT INTO tracker_transactions (tracker_id, transaction_id) SELECT 'demo-tracker', id FROM transactions WHERE user_id = ? LIMIT 2",
      ).bind(userId),
      env.DB.prepare(
        "INSERT INTO transfer_suggestion_dismissals (user_id, expense_id, income_id) SELECT ?1, e.id, i.id FROM transactions e, transactions i WHERE e.user_id = ?1 AND e.type = 'expense' AND i.user_id = ?1 AND i.type = 'income' LIMIT 1",
      ).bind(userId),
      env.DB.prepare(
        "INSERT INTO refund_links (user_id, original_id, refund_id) SELECT ?1, e.id, i.id FROM transactions e, transactions i WHERE e.user_id = ?1 AND e.type = 'expense' AND i.user_id = ?1 AND i.type = 'income' LIMIT 1",
      ).bind(userId),
      env.DB.prepare(
        'INSERT INTO category_tags (category_id, tag_id) SELECT c.id, t.id FROM categories c, tags t WHERE c.user_id = ?1 AND t.user_id = ?1 LIMIT 1',
      ).bind(userId),
      env.DB.prepare("INSERT INTO payee_ignored_names (user_id, name, normalized_name) VALUES (?, 'ATM', 'atm')").bind(
        userId,
      ),
      env.DB.prepare(
        "INSERT INTO transaction_templates (id, user_id, name, type, account_id, amount) SELECT 'demo-template', ?1, 'Coffee run', 'expense', id, '4.5' FROM accounts WHERE user_id = ?1 LIMIT 1",
      ).bind(userId),
      env.DB.prepare(
        "INSERT INTO transaction_template_tags (template_id, tag_id) SELECT 'demo-template', id FROM tags WHERE user_id = ? LIMIT 1",
      ).bind(userId),
      env.DB.prepare(
        "INSERT INTO transaction_automations (id, user_id, name, position, conditions, actions) VALUES ('demo-automation', ?, 'Fuel', 0, '{}', '[]')",
      ).bind(userId),
    ]);
    const before = await rowCounts();
    expect(before).toMatchObject({ user: 1, session: 1, passkey: 1 });
    expect(before.transactions).toBeGreaterThan(100);
    expect(before.accounts).toBe(4);
    expect(before).toMatchObject({
      // The sample ledger holds 1 group of 4; the inserts above add 1 group of 2.
      transaction_groups: 2,
      transaction_group_items: 6,
      // The sample ledger holds 2 category links and 4 picks; the inserts above add 1 and 2.
      tracker_categories: 3,
      tracker_transactions: 6,
      transfer_suggestion_dismissals: 1,
      refund_links: 1,
      payee_ignored_names: 1,
      category_tags: 1,
      transaction_templates: 1,
      transaction_template_tags: 1,
      transaction_automations: 1,
    });

    await setExpiry(stub, Date.now() - 1);
    await untilRemoved(stub, userId);

    expect(Object.values(await rowCounts()).every((n) => n === 0)).toBe(true);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(await state.storage.getAlarm()).toBeNull();
      expect([...(await state.storage.list())]).toEqual([]);
    });
  });

  it('keeps the account when the alarm runs before the expiry, and puts the alarm back on the expiry', async () => {
    const { stub, expiresAt } = await demoUser();
    const before = await rowCounts();

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await rowCounts()).toEqual(before);
    await runInDurableObject(stub, async (_instance, state) => expect(await state.storage.getAlarm()).toBe(expiresAt));
  });

  it('does not touch another user', async () => {
    const alice = await signUp('alice@example.com');
    const { stub, userId } = await demoUser();
    await setExpiry(stub, Date.now() - 1);
    await untilRemoved(stub, userId);

    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(1);
    expect((await alice.json('/api/accounts')).status).toBe(200);
  });

  it('sets the alarm again when the removal fails, and removes the account on the next alarm', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { stub, userId } = await demoUser();
      // Only the expiry moves into the past; the alarm stays on the original expiry, so the runtime does not fire it on
      // its own while the test reads the state in between, and the one alarm run is the one below.
      await runInDurableObject(stub, (_instance, state) => state.storage.put('demo', { expiresAt: Date.now() - 1 }));
      // The user delete is the last statement of the batch, so the whole removal fails and rolls back.
      await env.DB.exec(
        "CREATE TRIGGER refuse_user_delete BEFORE DELETE ON user BEGIN SELECT RAISE(ABORT, 'd1 unavailable'); END",
      );

      expect(await runDurableObjectAlarm(stub)).toBe(true);

      expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', userId)).toBe(1);
      await runInDurableObject(stub, async (_instance, state) => {
        expect(await state.storage.getAlarm()).toBeGreaterThan(Date.now());
      });

      await env.DB.exec('DROP TRIGGER refuse_user_delete');
      await untilRemoved(stub, userId);
      expect(Object.values(await rowCounts()).every((n) => n === 0)).toBe(true);
    } finally {
      await env.DB.exec('DROP TRIGGER IF EXISTS refuse_user_delete');
      error.mockRestore();
    }
  });

  it('removes the account before any account is revalued when the expiry is already due, and drops the change', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const demo = await demoUser();
      // The expiry passes while the change has not started: the alarm that the change sets finds it due first.
      await runInDurableObject(demo.stub, (_instance, state) =>
        state.storage.put('demo', { expiresAt: Date.now() - 1 }),
      );
      expect((await demo.request('/api/settings', changeToEur)).status).toBe(202);

      await untilRemoved(demo.stub, demo.userId);

      expect(Object.values(await rowCounts()).every((n) => n === 0)).toBe(true);
      expect(await demo.stub.baseCurrencyChange()).toBeNull();
      const events = log.mock.calls.map(([line]) => JSON.parse(String(line)) as { msg: string; event: string });
      expect(events.filter((e) => e.msg === 'base_currency_change').map((e) => e.event)).toEqual(['started']);
      expect(events).toContainEqual(expect.objectContaining({ msg: 'demo', event: 'removed' }));
    } finally {
      log.mockRestore();
    }
  });

  it('shares the alarm with the revalue: a finished revalue leaves the alarm on the expiry', async () => {
    const demo = await demoUser();
    const soon = Date.now() + 60_000;
    await setExpiry(demo.stub, soon);

    expect((await demo.request('/api/settings', changeToEur)).status).toBe(202);
    const alarm = () => runInDurableObject(demo.stub, (_instance, state) => state.storage.getAlarm());

    await finishChange(demo.userId);
    expect(await demo.stub.baseCurrencyChange()).toMatchObject({ state: 'done' });
    expect(await alarm()).toBe(soon);
  });
});

describe('refusals for a demo account', () => {
  it('refuses each restricted API route with 403 demo_restricted, and lets a normal user through', async () => {
    const demo = await demoUser();
    const alice = await signUp('alice@example.com');
    const routes = [
      ['/api/account/delete', { confirmEmail: 'demo' }],
      ['/api/import/backup', {}],
    ] as const;

    for (const [path, payload] of routes) {
      const refused = await demo.request(path, { method: 'POST', body: body(payload) });
      expect(refused.status, path).toBe(403);
      expect(await refused.json(), path).toEqual({ error: 'demo_restricted' });

      const allowed = await alice.json(path, { body: payload });
      expect(allowed.status, path).not.toBe(403);
    }
    // The demo's data is untouched by the refused deletion and restore.
    expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', demo.userId)).toBe(1);
  });

  it('refuses each restricted Better Auth endpoint with 403 demo_restricted, and lets a normal user through', async () => {
    const demo = await demoUser();
    const alice = await signUp('alice@example.com');
    const endpoints = [
      ['/change-email', { newEmail: 'new@example.com' }],
      ['/change-password', { currentPassword: 'a', newPassword: 'correct horse battery' }],
      ['/delete-user', { password: 'x' }],
      ['/link-social', { provider: 'github' }],
    ] as const;

    for (const [path, payload] of endpoints) {
      const refused = await demo.request(`/api/auth${path}`, { method: 'POST', body: body(payload) });
      expect(refused.status, path).toBe(403);
      expect(await refused.json(), path).toMatchObject({ message: 'demo_restricted' });

      const allowed = await alice.request(`/api/auth${path}`, { method: 'POST', body: payload });
      expect(allowed.status, path).not.toBe(403);
    }

    const registration = [
      ['/passkey/generate-register-options', {}],
      ['/passkey/verify-registration', { method: 'POST', body: { response: {} } }],
    ] as const;
    for (const [path, init] of registration) {
      const asDemo = await demo.request(`/api/auth${path}`, 'body' in init ? { ...init, body: body(init.body) } : {});
      expect(asDemo.status, path).toBe(403);
      expect(await asDemo.json(), path).toMatchObject({ message: 'demo_restricted' });
      expect((await alice.request(`/api/auth${path}`, init)).status, path).not.toBe(403);
    }

    const callback = '/api/auth/delete-user/callback?token=abc';
    const refused = await demo.request(callback);
    expect(refused.status, callback).toBe(403);
    expect(await refused.json(), callback).toMatchObject({ message: 'demo_restricted' });
    expect((await alice.request(callback)).status, callback).not.toBe(403);
  });

  it('keeps export and the base currency change available', async () => {
    const demo = await demoUser();
    expect((await demo.request('/api/export/backup.json')).status).toBe(200);
    expect((await demo.request('/api/settings', changeToEur)).status).toBe(202);
  });

  it('logs a refused event with the user id', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const demo = await demoUser();
      await demo.request('/api/import/backup', { method: 'POST', body: '{}' });
      await demo.request('/api/auth/change-email', { method: 'POST', body: body({ newEmail: 'a@example.com' }) });
      const refused = log.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.includes('"refused"'))
        .map((line) => JSON.parse(line));
      expect(refused).toEqual([
        { msg: 'demo', event: 'refused', userId: demo.userId },
        { msg: 'demo', event: 'refused', userId: demo.userId },
      ]);
    } finally {
      log.mockRestore();
    }
  });
});

describe('leaving a demo', () => {
  it('removes the demo account at once on sign out', async () => {
    const demo = await demoUser();
    expect(Object.values(await rowCounts()).some((n) => n > 0)).toBe(true);

    const response = await demo.request('/api/auth/sign-out', { method: 'POST', body: '{}' });

    expect(response.status).toBe(200);
    expect(Object.values(await rowCounts()).every((n) => n === 0)).toBe(true);
    await runInDurableObject(demo.stub, async (_instance, state) => {
      expect(await state.storage.getAlarm()).toBeNull();
      expect([...(await state.storage.list())]).toEqual([]);
    });
  });

  it('signs out and logs the failure when removing the demo throws; the sweep removes it later', async () => {
    const demo = await demoUser();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const broken = brokenLedger();
      const ctx = createExecutionContext();
      const response = await worker.fetch(
        new Request(`${API}/api/auth/sign-out`, {
          method: 'POST',
          headers: { cookie: demo.cookie, origin: ORIGIN, 'content-type': 'application/json' },
          body: '{}',
        }),
        { ...env, LEDGER: broken } as never,
        ctx,
      );
      await waitOnExecutionContext(ctx);

      expect(response.status).toBe(200);
      expect(error).toHaveBeenCalledWith('demo removal failed', demo.userId, expect.any(Error));
      expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', demo.userId)).toBe(1);
    } finally {
      error.mockRestore();
    }
  });

  it('leaves a normal user and their data alone on sign out', async () => {
    const alice = await signUp('alice@example.com');
    await alice.json('/api/accounts', { body: { name: 'Mine', currencyCode: 'USD' } });

    expect((await alice.request('/api/auth/sign-out', { method: 'POST', body: {} })).status).toBe(200);

    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM accounts')).toBe(1);
  });

  it('discards the demo and starts an empty account when the visitor signs up', async () => {
    const demo = await demoUser();

    const response = await demo.request('/api/auth/sign-up/email', {
      method: 'POST',
      body: body({ email: 'newcomer@example.com', password: 'correct horse battery', name: 'New' }),
    });

    expect(response.status).toBe(200);
    const { user } = await response.json<{ user: { id: string } }>();
    expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', demo.userId)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM transactions')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?', user.id)).toBe(0);
  });
});

describe('a failed sign up from a demo', () => {
  const signUpFromDemo = (demo: Awaited<ReturnType<typeof demoUser>>, email: string, password: string) =>
    demo.request('/api/auth/sign-up/email', { method: 'POST', body: body({ email, password, name: 'New' }) });

  it('keeps the demo when the password is too short', async () => {
    const demo = await demoUser();

    expect((await signUpFromDemo(demo, 'newcomer@example.com', 'short')).status).toBe(400);

    expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', demo.userId)).toBe(1);
    expect((await demo.request('/api/accounts')).status).toBe(200);
  });

  it('keeps the demo when the email is taken', async () => {
    await signUp('alice@example.com');
    const demo = await demoUser();

    expect((await signUpFromDemo(demo, 'alice@example.com', 'correct horse battery')).status).toBe(422);

    expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', demo.userId)).toBe(1);
    expect((await demo.request('/api/accounts')).status).toBe(200);
  });
});

describe('a sign up from a demo with email verification on', () => {
  const mail = { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'MT <no-reply@example.com>' };

  async function signUpFromDemo(demo: Awaited<ReturnType<typeof demoUser>>, email: string) {
    const ctx = createExecutionContext();
    const response = await worker.fetch(
      new Request(`${API}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { cookie: demo.cookie, origin: ORIGIN, 'content-type': 'application/json' },
        body: body({ email, password: 'correct horse battery', name: 'New' }),
      }),
      { ...env, ...mail } as never,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    return response;
  }

  const mailProvider = () =>
    vi.stubGlobal(
      'fetch',
      withSiteverify(async () => new Response('{}', { status: 200 })),
    );

  it('keeps the demo when the email is taken, though Better Auth answers 200 to hide it', async () => {
    mailProvider();
    try {
      await signUp('alice@example.com');
      const demo = await demoUser();

      expect((await signUpFromDemo(demo, 'alice@example.com')).status).toBe(200);

      expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', demo.userId)).toBe(1);
      expect((await demo.request('/api/accounts')).status).toBe(200);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('discards the demo when the sign up creates a new account', async () => {
    mailProvider();
    try {
      const demo = await demoUser();

      expect((await signUpFromDemo(demo, 'newcomer@example.com')).status).toBe(200);

      expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', demo.userId)).toBe(0);
      expect(await count('SELECT COUNT(*) AS n FROM user WHERE email = ?', 'newcomer@example.com')).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the daily sweep of demo accounts', () => {
  const HOUR = 3_600_000;

  /** An expired demo whose alarm was lost: the row says it is over, the object has no alarm. */
  async function lostAlarm(expiredAgo: number) {
    const demo = await demoUser();
    await env.DB.prepare('UPDATE user SET demo_expires_at = ? WHERE id = ?')
      .bind(Date.now() - expiredAgo, demo.userId)
      .run();
    await runInDurableObject(demo.stub, async (_instance, state) => {
      await state.storage.put('demo', { expiresAt: Date.now() + 4 * HOUR });
      await state.storage.deleteAlarm();
    });
    return demo;
  }

  it('removes a demo that expired more than an hour ago and whose alarm was lost, logging it', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const demo = await lostAlarm(2 * HOUR);

      expect(await sweepExpiredDemos(env)).toBe(1);

      expect(Object.values(await rowCounts()).every((n) => n === 0)).toBe(true);
      await runInDurableObject(demo.stub, async (_instance, state) => {
        expect([...(await state.storage.list())]).toEqual([]);
      });
      const swept = log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('"swept"'));
      expect(swept.map((line) => JSON.parse(line))).toEqual([{ msg: 'demo', event: 'swept', userId: demo.userId }]);
    } finally {
      log.mockRestore();
    }
  });

  it('leaves a demo that expired less than an hour ago, a live demo and a normal user', async () => {
    await signUp('alice@example.com');
    await lostAlarm(10 * 60_000);
    await demoUser();
    const before = await rowCounts();

    expect(await sweepExpiredDemos(env)).toBe(0);

    expect(await rowCounts()).toEqual(before);
  });

  it('removes several one at a time and carries on when one fails', async () => {
    const failing = await lostAlarm(3 * HOUR);
    await lostAlarm(2 * HOUR);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const broken = brokenLedger(failing.userId);

      expect(await sweepExpiredDemos({ ...env, LEDGER: broken } as never)).toBe(1);

      expect(await count('SELECT COUNT(*) AS n FROM user')).toBe(1);
      expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', failing.userId)).toBe(1);
      expect(error).toHaveBeenCalled();
    } finally {
      error.mockRestore();
      log.mockRestore();
    }
  });
});

describe('the daily demo start counts', () => {
  const NOW = new Date('2026-03-10T23:59:00Z');
  const NEXT_DAY = new Date('2026-03-11T00:00:00Z');
  const rows = async () =>
    (
      await env.DB.prepare('SELECT day, address_hash, starts FROM demo_start_count ORDER BY day').all<{
        day: string;
        address_hash: string;
        starts: number;
      }>()
    ).results;

  it('starts again on a new UTC day, under another hash, and deletes the earlier day', async () => {
    const limits = { ...env, DEMO_ADDRESS_DAILY_LIMIT: '1' };
    expect(await recordDemoStart(limits, IP, NOW)).toBe('recorded');
    const [first] = await rows();
    expect(await recordDemoStart(limits, IP, NOW)).toBe('address_limit');

    expect(await recordDemoStart(limits, IP, NEXT_DAY)).toBe('recorded');

    const after = await rows();
    expect(after.map(({ day, starts }) => [day, starts])).toEqual([['2026-03-11', 1]]);
    expect(after[0]!.address_hash).not.toBe(first!.address_hash);
  });

  it('is cleared of earlier days by the daily maintenance run, which keeps today’s', async () => {
    vi.mocked(globalThis.fetch).mockImplementation(async () => new Response(null, { status: 500 }));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const today = new Date().toISOString().slice(0, 10);
    await env.DB.prepare(
      "INSERT INTO demo_start_count (day, address_hash, starts) VALUES ('2026-01-01', 'a', 1), ('2026-01-02', 'b', 2), (?, 'c', 3)",
    )
      .bind(today)
      .run();

    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController(), env, ctx);
    await waitOnExecutionContext(ctx);

    expect((await rows()).map((r) => r.day)).toEqual([today]);
  });

  it.each([undefined, '', '0', '-1', '2.5', 'many'])(
    'allows 10 starts per address for a limit of %j',
    async (value) => {
      const limits = { ...env, DEMO_ADDRESS_DAILY_LIMIT: value };
      for (let n = 0; n < 10; n++) expect(await recordDemoStart(limits, IP, NOW)).toBe('recorded');
      expect(await recordDemoStart(limits, IP, NOW)).toBe('address_limit');
    },
  );

  it.each([undefined, '0', 'many'])('allows 300 starts a day for a limit of %j', async (value) => {
    await env.DB.prepare(
      "INSERT INTO demo_start_count (day, address_hash, starts) VALUES ('2026-03-10', 'others', 299)",
    ).run();
    const limits = { ...env, DEMO_DAILY_LIMIT: value };

    expect(await recordDemoStart(limits, IP, NOW)).toBe('recorded');
    expect(await recordDemoStart(limits, '198.51.100.9', NOW)).toBe('daily_limit');
  });
});

describe('demoAddressKey', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:DB8:0001:0002::', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['::ffff:cb00:7107', '203.0.113.7'],
    ['64:ff9b::203.0.113.7', '64:ff9b:0:0::/64'],
    [undefined, 'unknown'],
  ])('reads %s as %s', (address, key) => {
    expect(demoAddressKey(address)).toBe(key);
  });
});

describe('nextAlarmTime', () => {
  it('is the earlier of the two, the one that is set, or none', () => {
    expect(nextAlarmTime(100, 200)).toBe(100);
    expect(nextAlarmTime(300, 200)).toBe(200);
    expect(nextAlarmTime(null, 200)).toBe(200);
    expect(nextAlarmTime(100, null)).toBe(100);
    expect(nextAlarmTime(null, null)).toBeNull();
  });
});

describe('fixture quotes are visible to a demo account only', () => {
  const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

  /** A demo and a normal account, each with a EUR account and USD as the base currency; no real quote is stored. */
  async function demoAndNormal() {
    const demo = await demoUser();
    const demoAccounts = (await (await demo.request('/api/accounts')).json()) as {
      id: string;
      name: string;
      currencyCode: string;
    }[];
    const demoEuro = demoAccounts.find((a) => a.currencyCode === 'EUR')!;
    const alice = await signUp('alice@example.com');
    expect((await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } })).status).toBe(200);
    // An opening balance in EUR would itself need a EUR/USD quote, which a normal account has none of.
    const aliceEuro = (
      await alice.json('/api/accounts', { body: { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' } })
    ).body;
    return { demo, demoEuro, alice, aliceEuro };
  }

  it('serves a quote from GET /api/rates to the demo and answers 404 to a normal account', async () => {
    const { demo, alice } = await demoAndNormal();
    const path = `/api/rates?base=EUR&quote=USD&date=${monthAgo}`;

    const shown = await demo.request(path);
    expect(shown.status).toBe(200);
    expect(await shown.json()).toMatchObject({ rate: expect.stringMatching(/^1\.\d+$/) });
    expect((await alice.json(path)).status).toBe(404);
  });

  it('values a recurring rule in the base currency for the demo and leaves it null for a normal account', async () => {
    const { demo, demoEuro, alice, aliceEuro } = await demoAndNormal();
    const rule = (accountId: string) => ({
      name: 'Rent',
      accountId,
      type: 'expense',
      amount: '40',
      unit: 'month',
      startDate: monthAgo,
    });
    expect((await demo.request('/api/recurring', { method: 'POST', body: body(rule(demoEuro.id)) })).status).toBe(201);
    expect((await alice.json('/api/recurring', { body: rule(aliceEuro.id) })).status).toBe(201);

    const demoRules = (await (await demo.request('/api/recurring')).json()) as { refAmount: string | null }[];
    expect(demoRules[0]!.refAmount).toMatch(/^\d/);
    expect((await alice.json<{ refAmount: string | null }[]>('/api/recurring')).body[0]!.refAmount).toBeNull();
  });

  it('converts a goal account in another currency for the demo and flags the missing rate for a normal account', async () => {
    const { demo, demoEuro, alice, aliceEuro } = await demoAndNormal();
    const goal = { name: 'Holiday', currencyCode: 'USD', targetAmount: '1000' };
    const demoGoal = (await (await demo.request('/api/goals', { method: 'POST', body: body(goal) })).json()) as {
      id: string;
    };
    const aliceGoal = (await alice.json('/api/goals', { body: goal })).body;
    const linkTo = (accountId: string) => ({ accounts: [{ accountId, sharePercent: '100' }] });
    const linked = await demo.request(`/api/goals/${demoGoal.id}/accounts`, {
      method: 'PUT',
      body: body(linkTo(demoEuro.id)),
    });
    expect(linked.status).toBe(200);
    const aliceLinked = await alice.json(`/api/goals/${aliceGoal.id}/accounts`, {
      method: 'PUT',
      body: linkTo(aliceEuro.id),
    });
    expect(aliceLinked.status).toBe(200);

    const demoGoals = (await (await demo.request('/api/goals')).json()) as { accounts: Record<string, unknown>[] }[];
    const demoOwn = demoGoals.find((g) => g.accounts.some((a) => a.accountId === demoEuro.id))!;
    expect(demoOwn.accounts[0]).toMatchObject({ rateMissing: false });
    const [aliceSeen] = (await alice.json<{ accounts: Record<string, unknown>[] }[]>('/api/goals')).body;
    expect(aliceSeen!.accounts[0]).toMatchObject({ backed: '0', rateMissing: true });
  });

  it('prices a backdated CSV row for the demo and reports the missing rate to a normal account', async () => {
    const { demo, demoEuro, alice, aliceEuro } = await demoAndNormal();
    const csv = (account: string) => `date,account,type,amount,category,note\n${monthAgo},${account},expense,10,,\n`;

    const priced = await demo.request('/api/import/transactions', {
      method: 'POST',
      body: body({ csv: csv(demoEuro.name), dryRun: true }),
    });
    expect(priced.status).toBe(200);
    expect(await priced.json()).toMatchObject({ rows: 1, imported: 0 });

    const refused = await alice.json('/api/import/transactions', { body: { csv: csv(aliceEuro.name), dryRun: true } });
    expect(refused.status).toBe(422);
    expect(refused.body.problems[0].message).toMatch(/^no exchange rate EUR\/USD on or before \d{4}-\d{2}-\d{2}$/);
  });
});
