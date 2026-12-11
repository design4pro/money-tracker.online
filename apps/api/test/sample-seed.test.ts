import Big from 'big.js';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { TransactionGroupDto } from '@mt/shared';

import worker from '../src/index';
import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { storeSampleRates } from '../src/lib/sample-rates';
import { ORIGIN, resetDatabase, signUp as signUpUser } from './helpers';

/** The routes read the real clock, so the sample ledger is seeded relative to it. */
const TODAY = new Date().toISOString().slice(0, 10);

beforeEach(resetDatabase);

const signUp = signUpUser;

const LEDGER_TABLES = ['accounts', 'transactions', 'payees', 'tags', 'budget_lines', 'goals', 'recurring_payments'];

/** Row counts of the user's ledger tables, to compare before and after a refused seed. */
async function ledgerCounts(userId: string) {
  const counts: Record<string, number> = {};
  for (const table of [...LEDGER_TABLES, 'categories']) {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`)
      .bind(userId)
      .first<{ n: number }>();
    counts[table] = row!.n;
  }
  return counts;
}

interface AccountDto {
  id: string;
  name: string;
  currencyCode: string;
  currentBalance: string;
  refCurrentBalance: string;
  creditLimit: string;
}

describe('LedgerDO.seedSampleData', () => {
  it('seeds a fresh user with balances that match their transactions and a net worth that matches the accounts', async () => {
    await storeSampleRates(getDb(env.DB), TODAY);
    const alice = await signUp('alice@example.com');

    expect(await env.LEDGER.getByName(alice.userId).seedSampleData({ today: TODAY, seed: 1 })).toEqual({ ok: true });

    const accounts = (await alice.json<AccountDto[]>('/api/accounts')).body;
    expect(accounts.map((a) => [a.name, a.currencyCode]).sort()).toEqual([
      ['Cash wallet', 'PLN'],
      ['Everyday account', 'USD'],
      ['Savings', 'USD'],
      ['Travel card', 'EUR'],
    ]);
    for (const account of accounts) {
      expect((await checkInvariant(env.DB, { accountId: account.id })).ok, account.name).toBe(true);
    }

    const total = accounts.reduce((sum, a) => sum.plus(a.refCurrentBalance), new Big(0));
    expect(total.gt(0)).toBe(true);
    const overview = (await alice.json<{ netWorth: string }>('/api/analytics/overview')).body;
    expect(overview.netWorth).toBe(total.toFixed());
  });

  it('gives every dashboard widget data', async () => {
    await storeSampleRates(getDb(env.DB), TODAY);
    const alice = await signUp('alice@example.com');
    await env.LEDGER.getByName(alice.userId).seedSampleData({ today: TODAY, seed: 1 });
    const get = async <T>(path: string) => {
      const response = await alice.json<T>(path);
      expect(response.status, path).toBe(200);
      return response.body;
    };

    // Balance trend, Net worth, Cash flow and Expenses structure.
    const overview = await get<{
      trend: { income: string; expense: string }[];
      netWorthTrend: { netWorth: string }[];
      byCategory: unknown[];
      netWorth: string;
    }>('/api/analytics/overview?months=12');
    expect(overview.trend.every((m) => new Big(m.income).gt(0) && new Big(m.expense).gt(0))).toBe(true);
    expect(overview.netWorthTrend.map((m) => m.netWorth)).toHaveLength(12);
    expect(overview.byCategory.length).toBeGreaterThan(3);
    const from = new Date(Date.now() - 89 * 86_400_000).toISOString().slice(0, 10);
    const history = await get<{ points: unknown[]; closing: string }>(`/api/analytics/balance-history?from=${from}`);
    expect(history.points).toHaveLength(90);
    expect(history.closing).toBe(overview.netWorth);

    // Latest transactions.
    const latest = await get<{ items: { isPlanned: boolean }[] }>('/api/transactions?limit=20');
    expect(latest.items.filter((t) => !t.isPlanned).length).toBeGreaterThan(5);

    // Categories watchlist: every watched category spent something over the last year.
    const watchlist = await get<{ categories: { series: { amount: string }[] }[] }>(
      '/api/analytics/spending-by-category/monthly?months=12',
    );
    expect(watchlist.categories).toHaveLength(6);
    for (const { series } of watchlist.categories) expect(series.some((m) => new Big(m.amount).gt(0))).toBe(true);

    // Credit utilization: a card with a limit and an open balance within it.
    const card = (await get<AccountDto[]>('/api/accounts')).find((a) => new Big(a.creditLimit).gt(0))!;
    const owed = new Big(card.currentBalance).neg();
    expect(owed.gt(0) && owed.lt(card.creditLimit)).toBe(true);

    // Recurring, Budget, Goals and FIRE.
    const recurring = await get<{ nextDate: string }[]>('/api/recurring');
    expect(recurring.length).toBeGreaterThanOrEqual(3);
    expect(recurring.every((r) => r.nextDate > TODAY)).toBe(true);

    const budget = await get<{ lines: { assigned: string; spent: string }[] }>('/api/budget');
    expect(budget.lines.length).toBeGreaterThanOrEqual(4);
    expect(budget.lines.every((l) => new Big(l.assigned).gt(0) && new Big(l.spent).gt(0))).toBe(true);

    const goals = await get<{ backed: string; percent: number; rateMissing?: boolean }[]>('/api/goals');
    expect(goals.length).toBeGreaterThanOrEqual(3);
    expect(goals.some((g) => g.rateMissing)).toBe(false);
    expect(goals.every((g) => new Big(g.backed).gt(0) && g.percent > 0 && g.percent < 100)).toBe(true);

    const fire = await get<{ saved: string; eta: unknown }>('/api/analytics/fire');
    expect(new Big(fire.saved).gt(0)).toBe(true);
    expect(fire.eta).not.toBeNull();
  });

  it('lists the weekend trip as a transaction group of the seeded user, with its count, dates and net', async () => {
    await storeSampleRates(getDb(env.DB), TODAY);
    const alice = await signUp('alice@example.com');
    await env.LEDGER.getByName(alice.userId).seedSampleData({ today: TODAY, seed: 1 });

    const groups = (await alice.json<TransactionGroupDto[]>('/api/transaction-groups')).body;
    expect(groups.map((g) => g.name)).toEqual(['Weekend in Kraków']);
    const group = groups[0]!;
    expect(group.summary.count).toBe(4);
    const twoDaysAgo = new Date(Date.parse(TODAY) - 2 * 86_400_000).toISOString().slice(0, 10);
    expect([group.dateFrom?.slice(0, 10), group.dateTo?.slice(0, 10)]).toEqual([twoDaysAgo, TODAY]);

    // All four are expenses, so the net is minus their base values.
    const { items } = (await alice.json<{ items: { refAmount: string }[] }>(`/api/transactions?groupId=${group.id}`))
      .body;
    expect(items).toHaveLength(4);
    const spent = items.reduce((sum, t) => sum.plus(t.refAmount), new Big(0));
    expect(group.summary.net).toBe(spent.times(-1).toFixed());
  });

  it('prices a normal user with the seeded rates, so a backdated write in another currency works', async () => {
    await storeSampleRates(getDb(env.DB), TODAY);
    const alice = await signUp('alice@example.com');
    await env.LEDGER.getByName(alice.userId).seedSampleData({ today: TODAY, seed: 1 });
    const travel = (await alice.json<AccountDto[]>('/api/accounts')).body.find((a) => a.currencyCode === 'EUR')!;
    const date = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);

    const written = await alice.json('/api/transactions', {
      body: { accountId: travel.id, type: 'expense', amount: '12.50', time: `${date}T12:00:00.000Z` },
    });
    expect(written.status).toBe(201);
  });

  it('never replaces a real quote or a fixture quote of the demo path', async () => {
    const day = `${TODAY.slice(0, 8)}01`;
    await storeRates(getDb(env.DB), 'frankfurter', [{ baseCode: 'EUR', quoteCode: 'USD', date: day, rate: '9.0000' }]);
    await storeRates(getDb(env.DB), 'sample', [{ baseCode: 'EUR', quoteCode: 'PLN', date: day, rate: '9.0000' }]);
    await storeSampleRates(getDb(env.DB), TODAY);
    const row = (quote: string) =>
      env.DB.prepare('SELECT provider, rate FROM exchange_rates WHERE base_code = ? AND quote_code = ? AND date = ?')
        .bind('EUR', quote, day)
        .first<{ provider: string; rate: string }>();
    expect(await row('USD')).toMatchObject({ provider: 'frankfurter', rate: '9' });
    expect(await row('PLN')).toMatchObject({ provider: 'sample', rate: '9' });
  });

  it('refuses a second seed on a non-empty ledger and writes nothing', async () => {
    await storeSampleRates(getDb(env.DB), TODAY);
    const alice = await signUp('alice@example.com');
    const ledger = env.LEDGER.getByName(alice.userId);
    expect(await ledger.seedSampleData({ today: TODAY, seed: 1 })).toEqual({ ok: true });
    const before = await ledgerCounts(alice.userId);

    expect(await ledger.seedSampleData({ today: TODAY, seed: 2 })).toEqual({ ok: false, error: 'account_not_empty' });
    expect(await ledgerCounts(alice.userId)).toEqual(before);
  });

  it('refuses a user who already has an account, leaving their ledger as it was', async () => {
    await storeSampleRates(getDb(env.DB), TODAY);
    const bob = await signUp('bob@example.com');
    await bob.json('/api/accounts', { body: { name: 'Mine', currencyCode: 'USD' } });
    const before = await ledgerCounts(bob.userId);

    expect(await env.LEDGER.getByName(bob.userId).seedSampleData({ today: TODAY, seed: 1 })).toEqual({
      ok: false,
      error: 'account_not_empty',
    });
    expect(await ledgerCounts(bob.userId)).toEqual(before);
  });

  it('writes nothing when the exchange rates do not reach back over the history', async () => {
    const carol = await signUp('carol@example.com');
    const before = await ledgerCounts(carol.userId);

    expect(await env.LEDGER.getByName(carol.userId).seedSampleData({ today: TODAY, seed: 1 })).toEqual({
      ok: false,
      error: 'missing_rates',
    });
    expect(await ledgerCounts(carol.userId)).toEqual(before);
  });

  it('keeps two users apart: ids are global, so each gets their own', async () => {
    await storeSampleRates(getDb(env.DB), TODAY);
    const alice = await signUp('alice@example.com');
    const bob = await signUp('bob@example.com');

    expect(await env.LEDGER.getByName(alice.userId).seedSampleData({ today: TODAY, seed: 1 })).toEqual({ ok: true });
    expect(await env.LEDGER.getByName(bob.userId).seedSampleData({ today: TODAY, seed: 1 })).toEqual({ ok: true });
    const counts = await Promise.all([alice, bob].map((u) => ledgerCounts(u.userId)));
    expect(counts[0]).toEqual(counts[1]);
  });
});

describe('POST /api/dev/sample-data', () => {
  const post = (cookie: string, bindings: object, body: object = {}) => {
    const request = new Request('https://api.example.com/api/dev/sample-data', {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return worker.fetch(
      request,
      { ...env, ...bindings } as never,
      { waitUntil() {}, passThroughOnException() {} } as never,
    );
  };

  it('is closed unless the local flag is set', async () => {
    const alice = await signUp('alice@example.com');
    expect((await post(alice.cookie, {})).status).toBe(404);
    expect((await post(alice.cookie, { ENABLE_DEV_SEED: 'false' })).status).toBe(404);
    expect((await alice.json('/api/dev/sample-data', { body: {} })).status).toBe(404);
  });

  it('stays closed on a deployed host even with the flag set', async () => {
    const alice = await signUp('alice@example.com');
    expect((await post(alice.cookie, { ENABLE_DEV_SEED: 'true' })).status).toBe(404);
    expect(
      (await post(alice.cookie, { ENABLE_DEV_SEED: 'true', BASE_URL: 'https://app.money-tracker.online' })).status,
    ).toBe(404);
    expect(await ledgerCounts(alice.userId)).toMatchObject({ accounts: 0, transactions: 0 });
  });

  it('seeds the signed-in user on a local host, once', async () => {
    const local = { ENABLE_DEV_SEED: 'true', BASE_URL: 'https://localhost:8787' };
    const alice = await signUp('alice@example.com');

    const first = await post(alice.cookie, local);
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ seeded: true });
    expect((await ledgerCounts(alice.userId)).accounts).toBe(4);

    const second = await post(alice.cookie, local);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: 'account_not_empty' });
  });

  it('seeds relative to a given day, so a scripted run is repeatable', async () => {
    const local = { ENABLE_DEV_SEED: 'true', BASE_URL: 'https://localhost:8787' };
    const alice = await signUp('alice@example.com');

    const seeded = await post(alice.cookie, local, { today: '2026-06-15' });
    expect(seeded.status).toBe(201);

    // The history covers the 36 months that end with the month of the given day.
    const earliest = await env.DB.prepare('SELECT MIN(time) AS earliest FROM transactions WHERE user_id = ?')
      .bind(alice.userId)
      .first<{ earliest: number }>();
    expect(new Date(earliest!.earliest).toISOString().slice(0, 7)).toBe('2023-07');
  });

  it('answers 404, not a validation error, off a local host', async () => {
    const alice = await signUp('alice@example.com');
    const deployed = { ENABLE_DEV_SEED: 'true', BASE_URL: 'https://app.money-tracker.online' };
    expect((await post(alice.cookie, deployed, { today: '15 June' })).status).toBe(404);
  });

  it('takes an id salt: a fresh database gets the same ids again, and a reused salt is refused', async () => {
    const local = { ENABLE_DEV_SEED: 'true', BASE_URL: 'https://localhost:8787' };
    const accountIds = async (userId: string) => {
      const { results } = await env.DB.prepare('SELECT id FROM accounts WHERE user_id = ? ORDER BY name')
        .bind(userId)
        .all<{ id: string }>();
      return results.map((row) => row.id);
    };

    const alice = await signUp('alice@example.com');
    expect((await post(alice.cookie, local, { idSalt: 'screenshots' })).status).toBe(201);
    const first = await accountIds(alice.userId);
    expect(first).toHaveLength(4);

    // Ids are global, so a second ledger cannot reuse the salt.
    const bob = await signUp('bob@example.com');
    expect((await post(bob.cookie, local, { idSalt: 'screenshots' })).status).toBe(500);
    expect((await post(bob.cookie, local)).status).toBe(201);

    await resetDatabase();
    const carol = await signUp('carol@example.com');
    expect((await post(carol.cookie, local, { idSalt: 'screenshots' })).status).toBe(201);
    expect(await accountIds(carol.userId)).toEqual(first);
  });

  it('refuses a day that is not a calendar date', async () => {
    const local = { ENABLE_DEV_SEED: 'true', BASE_URL: 'https://localhost:8787' };
    const alice = await signUp('alice@example.com');
    expect((await post(alice.cookie, local, { today: '15 June' })).status).toBe(422);
  });
});
