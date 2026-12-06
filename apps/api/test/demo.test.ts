import {
  createExecutionContext,
  runDurableObjectAlarm,
  runInDurableObject,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import worker from '../src/index';
import { getDb } from '../src/lib/db';
import { DEMO_LIFETIME_MS, nextAlarmTime } from '../src/lib/demo';
import { storeRates } from '../src/lib/rates';
import { fetchWorker, finishChange, ORIGIN, resetDatabase, signUp } from './helpers';

const API = 'https://api.example.com';
const IP = '203.0.113.7';

const allow = { limit: async () => ({ success: true }) };

/** `POST /api/demo` with the demo switched on and the per-IP limiter open, unless a test says otherwise. */
async function startDemo(bindings: object = {}, headers: Record<string, string> = {}) {
  const ctx = createExecutionContext();
  const request = new Request(`${API}/api/demo`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'cf-connecting-ip': IP, ...headers },
  });
  const response = await worker.fetch(
    request,
    { ...env, DEMO_ENABLED: 'true', DEMO_LIMITER: allow, ...bindings } as never,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

const count = async (sql: string, ...params: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...params)
    .first<{ n: number }>())!.n;

beforeEach(resetDatabase);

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
    const post = async (headers: Record<string, string>) => {
      const ctx = createExecutionContext();
      const response = await worker.fetch(
        new Request(`${API}/api/demo`, { method: 'POST', headers: { 'cf-connecting-ip': IP, ...headers } }),
        { ...env, DEMO_ENABLED: 'true', DEMO_LIMITER: { limit } } as never,
        ctx,
      );
      await waitOnExecutionContext(ctx);
      return response;
    };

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
    expect(await (await get({})).json()).toMatchObject({ demo: false });
    expect(await (await get({ DEMO_ENABLED: 'true' })).json()).toMatchObject({ demo: true });
  });
});

/** Row counts of every table that a user's data lives in; the currency list and the exchange rates are shared. */
async function rowCounts(): Promise<Record<string, number>> {
  const shared = new Set(['currencies', 'exchange_rates', 'd1_migrations']);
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

/** Moves the demo's expiry and the object's alarm, as if time had passed. */
const setExpiry = (stub: ReturnType<typeof env.LEDGER.getByName>, expiresAt: number) =>
  runInDurableObject(stub, async (_instance, state) => {
    await state.storage.put('demo', { expiresAt });
    await state.storage.setAlarm(expiresAt);
  });

/** An alarm set in the past fires on its own in the test runtime, so this runs it if it is still pending and waits. */
async function untilRemoved(stub: ReturnType<typeof env.LEDGER.getByName>, userId: string) {
  for (let attempt = 0; attempt < 200; attempt++) {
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
    const before = await rowCounts();
    expect(before).toMatchObject({ user: 1, session: 1 });
    expect(before.transactions).toBeGreaterThan(100);
    expect(before.accounts).toBe(4);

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
      await setExpiry(stub, Date.now() - 1);
      // The user delete is the last statement of the batch, so the whole removal fails and rolls back.
      await env.DB.exec(
        "CREATE TRIGGER refuse_user_delete BEFORE DELETE ON user BEGIN SELECT RAISE(ABORT, 'd1 unavailable'); END",
      );

      await runDurableObjectAlarm(stub);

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

describe('nextAlarmTime', () => {
  it('is the earlier of the two, the one that is set, or none', () => {
    expect(nextAlarmTime(100, 200)).toBe(100);
    expect(nextAlarmTime(300, 200)).toBe(200);
    expect(nextAlarmTime(null, 200)).toBe(200);
    expect(nextAlarmTime(100, null)).toBe(100);
    expect(nextAlarmTime(null, null)).toBeNull();
  });
});
