import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { BalanceHistoryDto, NetWorthHistoryDto, OverviewDto } from '@mt/shared';

import worker from '../src/index';
import { countingD1, ORIGIN, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const dayOffset = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const noon = (day: string) => `${day}T12:00:00.000Z`;

/** An account that exists from `createdOn`; the API always creates one as of now. */
const createAccount = async (body: Record<string, unknown> = {}, createdOn = '2025-01-01', client = alice) => {
  const res = await client.json<{ id: string }>('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100', refInitialBalance: '100', ...body },
  });
  expect(res.status).toBe(201);
  await env.DB.prepare('UPDATE accounts SET created_at = ? WHERE id = ?')
    .bind(Date.parse(noon(createdOn)), res.body.id)
    .run();
  return res.body;
};
const move =
  (type: 'income' | 'expense') =>
  async (accountId: string, amount: string, day: string, extra: Record<string, unknown> = {}) => {
    const res = await alice.json<{ id: string }>('/api/transactions', {
      body: { accountId, type, amount, refAmount: amount, time: noon(day), ...extra },
    });
    expect(res.status).toBe(201);
    return res.body;
  };
const spend = move('expense');
const earn = move('income');

const netWorthHistory = async (query: string, client = alice) => {
  const res = await client.json<NetWorthHistoryDto>(`/api/analytics/net-worth-history?${query}`);
  expect(res.status).toBe(200);
  return res.body;
};
const values = async (query: string) => (await netWorthHistory(query)).points.map((p) => p.netWorth);
const Q1 = 'from=2026-01-01&to=2026-03-31&granularity=month';
const onlyAssets = (assets: Record<string, string>) => ({ assets, liabilities: {} });

/** The D1 queries one request makes, and how many points it answers. */
const queriesOf = async (query: string) => {
  const { d1, counter } = countingD1(env.DB);
  const ctx = createExecutionContext();
  const request = new Request(`https://api.example.com/api/analytics/net-worth-history?${query}`, {
    headers: { cookie: alice.cookie, origin: ORIGIN },
  });
  const res = await worker.fetch(request, { ...env, DB: d1 } as never, ctx);
  await waitOnExecutionContext(ctx);
  expect(res.status).toBe(200);
  const { points } = await res.json<NetWorthHistoryDto>();
  return { points: points.length, queries: counter.queries };
};

describe('GET /analytics/net-worth-history', () => {
  it('gives the net worth at the end of each bucket and the change from the first point to the last', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    const { id } = await createAccount();
    await earn(id, '50', '2026-01-31');
    await spend(id, '30.10', '2026-02-01');
    await earn(id, '105.10', '2026-03-20');

    expect(await netWorthHistory('from=2026-01-15&to=2026-03-20&granularity=month')).toEqual({
      from: '2026-01-15',
      to: '2026-03-20',
      granularity: 'month',
      currencyCode: 'USD',
      points: [
        {
          date: '2026-01-31',
          netWorth: '150',
          assets: '150',
          liabilities: '0',
          byCategory: { general: '150' },
          byCategoryBySide: onlyAssets({ general: '150' }),
        },
        {
          date: '2026-02-28',
          netWorth: '119.9',
          assets: '119.9',
          liabilities: '0',
          byCategory: { general: '119.9' },
          byCategoryBySide: onlyAssets({ general: '119.9' }),
        },
        {
          date: '2026-03-20',
          netWorth: '225',
          assets: '225',
          liabilities: '0',
          byCategory: { general: '225' },
          byCategoryBySide: onlyAssets({ general: '225' }),
        },
      ],
      change: '75',
      changePercent: 50,
    });
  });

  it('equals the balance history on every point, and the Net worth widget today', async () => {
    const wallet = await createAccount({}, dayOffset(-300));
    const bank = await createAccount({ name: 'Bank', initialBalance: '7', refInitialBalance: '7' }, dayOffset(-90));
    await earn(wallet.id, '40', dayOffset(-200));
    await spend(bank.id, '3.25', dayOffset(-45));
    await spend(wallet.id, '11', dayOffset(0));
    // Dated later, so it is not in any point yet.
    await spend(wallet.id, '99', dayOffset(20));

    const body = await netWorthHistory(`from=${dayOffset(-250)}&to=${dayOffset(40)}&granularity=week`);

    expect(body.to).toBe(dayOffset(0));
    expect(body.points.at(-1)!.date).toBe(dayOffset(0));
    for (const { date, netWorth } of body.points) {
      const day = (await alice.json<BalanceHistoryDto>(`/api/analytics/balance-history?from=${date}&to=${date}`)).body;
      expect({ date, netWorth }).toEqual({ date, netWorth: day.points[0]!.balance });
    }
    const overview = (await alice.json<OverviewDto>('/api/analytics/overview')).body;
    expect(body.points.at(-1)!.netWorth).toBe(overview.netWorth);
  });

  it('splits each point into assets, liabilities and account categories, a loan always a liability', async () => {
    await createAccount({ category: 'current-account', initialBalance: '100.10', refInitialBalance: '100.10' });
    const second = await createAccount({ name: 'Joint', category: 'current-account' });
    const card = await createAccount({
      name: 'Card',
      category: 'credit-card',
      initialBalance: '0',
      refInitialBalance: '0',
    });
    const loan = await createAccount({
      name: 'Loan',
      category: 'loan',
      initialBalance: '-500',
      refInitialBalance: '-500',
    });
    await spend(second.id, '130', '2026-02-10');
    await spend(card.id, '0.20', '2026-03-10');
    // Paid off past zero: a loan stays on the liability side.
    await earn(loan.id, '520', '2026-03-10');

    expect((await netWorthHistory(Q1)).points).toEqual([
      {
        date: '2026-01-31',
        netWorth: '-299.9',
        assets: '200.1',
        liabilities: '-500',
        byCategory: { 'current-account': '200.1', 'credit-card': '0', loan: '-500' },
        byCategoryBySide: {
          assets: { 'current-account': '200.1', 'credit-card': '0' },
          liabilities: { loan: '-500' },
        },
      },
      {
        date: '2026-02-28',
        netWorth: '-429.9',
        assets: '100.1',
        liabilities: '-530',
        byCategory: { 'current-account': '70.1', 'credit-card': '0', loan: '-500' },
        byCategoryBySide: {
          assets: { 'current-account': '100.1', 'credit-card': '0' },
          liabilities: { 'current-account': '-30', loan: '-500' },
        },
      },
      {
        date: '2026-03-31',
        netWorth: '89.9',
        assets: '100.1',
        liabilities: '-10.2',
        byCategory: { 'current-account': '70.1', 'credit-card': '-0.2', loan: '20' },
        byCategoryBySide: {
          assets: { 'current-account': '100.1' },
          liabilities: { 'current-account': '-30', 'credit-card': '-0.2', loan: '20' },
        },
      },
    ]);
  });

  it('gives each side its own account categories, so a category with accounts on both sides is not netted', async () => {
    const current = { category: 'current-account' };
    await createAccount({ ...current, initialBalance: '100.10', refInitialBalance: '100.10' });
    await createAccount({ ...current, name: 'Overdrawn', initialBalance: '-30.05', refInitialBalance: '-30.05' });
    await createAccount({ name: 'Card', category: 'credit-card', initialBalance: '-0.20', refInitialBalance: '-0.20' });
    await createAccount({ name: 'Loan', category: 'loan', initialBalance: '20', refInitialBalance: '20' });

    const [point] = (await netWorthHistory('from=2026-01-31&to=2026-01-31&granularity=week')).points;

    expect(point).toEqual({
      date: '2026-01-31',
      netWorth: '89.85',
      assets: '100.1',
      liabilities: '-10.25',
      byCategory: { 'current-account': '70.05', 'credit-card': '-0.2', loan: '20' },
      byCategoryBySide: {
        assets: { 'current-account': '100.1' },
        liabilities: { 'current-account': '-30.05', 'credit-card': '-0.2', loan: '20' },
      },
    });
  });

  it('moves an overdrawn account to the liabilities on the day it goes below 0', async () => {
    const { id } = await createAccount();
    await spend(id, '100', '2026-03-09');
    await spend(id, '0.01', '2026-03-10');
    const sides = async (day: string) => {
      const [point] = (await netWorthHistory(`from=${day}&to=${day}&granularity=week`)).points;
      return [point!.assets, point!.liabilities, point!.netWorth];
    };

    expect(await sides('2026-03-08')).toEqual(['100', '0', '100']);
    expect(await sides('2026-03-09')).toEqual(['0', '0', '0']);
    expect(await sides('2026-03-10')).toEqual(['0', '-0.01', '-0.01']);
  });

  it('splits on own funds, so the credit-limit setting applies first', async () => {
    await createAccount({
      category: 'credit-card',
      initialBalance: '700',
      refInitialBalance: '700',
      creditLimit: '1000',
    });
    const today = `from=${dayOffset(0)}&to=${dayOffset(0)}&granularity=week`;
    expect((await netWorthHistory(today)).points).toEqual([
      {
        date: dayOffset(0),
        netWorth: '700',
        assets: '700',
        liabilities: '0',
        byCategory: { 'credit-card': '700' },
        byCategoryBySide: onlyAssets({ 'credit-card': '700' }),
      },
    ]);

    await alice.json('/api/settings', { method: 'PATCH', body: { includeCreditLimitInStats: true } });

    expect((await netWorthHistory(today)).points).toEqual([
      {
        date: dayOffset(0),
        netWorth: '-300',
        assets: '0',
        liabilities: '-300',
        byCategory: { 'credit-card': '-300' },
        byCategoryBySide: { assets: {}, liabilities: { 'credit-card': '-300' } },
      },
    ]);
  });

  it('counts an account from the day it was created', async () => {
    await createAccount();
    await createAccount({ name: 'Later', initialBalance: '40', refInitialBalance: '40' }, '2026-02-15');

    expect(await values(Q1)).toEqual(['100', '140', '140']);
  });

  it('subtracts the credit limit when the setting is on', async () => {
    await createAccount({
      category: 'credit-card',
      initialBalance: '1200',
      refInitialBalance: '1200',
      creditLimit: '1000',
    });
    expect(await values(Q1)).toEqual(['1200', '1200', '1200']);

    await alice.json('/api/settings', { method: 'PATCH', body: { includeCreditLimitInStats: true } });

    expect(await values(Q1)).toEqual(['200', '200', '200']);
  });

  it('counts ref amounts and a split once, and leaves out planned and trashed rows and excluded accounts', async () => {
    const usd = await createAccount();
    const eur = await createAccount({
      name: 'Euro',
      currencyCode: 'EUR',
      initialBalance: '50',
      refInitialBalance: '60',
    });
    const hidden = await createAccount({ name: 'Hidden', initialBalance: '1000', refInitialBalance: '1000' });
    await alice.json(`/api/accounts/${hidden.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    await spend(eur.id, '10', '2026-01-10', { refAmount: '12' });
    const divided = await spend(usd.id, '20', '2026-01-10');
    const split = await alice.json(`/api/transactions/${divided.id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: null, amount: '15' },
          { categoryId: null, amount: '5' },
        ],
      },
    });
    expect(split.status).toBe(200);
    const trashed = await spend(usd.id, '1', '2026-01-10');
    expect((await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBeLessThan(300);
    await spend(usd.id, '2', '2026-01-10', { isPlanned: true });
    await spend(hidden.id, '4', '2026-01-10');
    // Left out of statistics, but the money did leave the account, so net worth has it, as the balance history does.
    const excluded = await spend(usd.id, '3', '2026-01-10');
    const marked = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [excluded.id], excludeFromStats: true },
    });
    expect(marked.status).toBe(200);
    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: usd.id,
        toAccountId: eur.id,
        fromAmount: '8',
        toAmount: '8',
        refAmount: '8',
        time: noon('2026-01-10'),
      },
    });
    expect(transfer.status).toBe(201);

    // 100 + 60, less 12, 20 and 3; the transfer moves 8 between two counted accounts.
    expect((await netWorthHistory('from=2026-01-01&to=2026-01-31&granularity=month')).points).toEqual([
      {
        date: '2026-01-31',
        netWorth: '125',
        assets: '125',
        liabilities: '0',
        byCategory: { general: '125' },
        byCategoryBySide: onlyAssets({ general: '125' }),
      },
    ]);
  });

  it('has no percentage when the first point is 0', async () => {
    await createAccount({}, '2026-02-15');

    const body = await netWorthHistory(Q1);

    expect(body).toMatchObject({ change: '100', changePercent: null });
    expect(body.points.map((p) => p.netWorth)).toEqual(['0', '100', '100']);
  });

  it('answers zeros for a user with nothing, so another user sees none of the figures', async () => {
    await createAccount();

    const body = await netWorthHistory(Q1, bob);

    expect(body.points).toEqual(
      ['2026-01-31', '2026-02-28', '2026-03-31'].map((date) => ({
        date,
        netWorth: '0',
        assets: '0',
        liabilities: '0',
        byCategory: {},
        byCategoryBySide: { assets: {}, liabilities: {} },
      })),
    );
    expect(body).toMatchObject({ change: '0', changePercent: null });
  });

  it('has no points for a range that starts after today', async () => {
    await createAccount();

    const body = await netWorthHistory(`from=${dayOffset(5)}&to=${dayOffset(40)}&granularity=week`);

    expect(body).toMatchObject({ to: dayOffset(0), points: [], change: '0', changePercent: null });
  });

  it('takes 500 points, counted after the range is capped at today', async () => {
    await createAccount();
    // 500 years ending this year, and far into the future.
    const first = Number(dayOffset(0).slice(0, 4)) - 499;

    const body = await netWorthHistory(`from=${first}-01-01&to=9999-12-31&granularity=year`);

    expect(body.points).toHaveLength(500);
    expect(body.points.at(-1)!.netWorth).toBe('100');
  });

  it('makes as many D1 queries for 60 points as for 2', async () => {
    const { id } = await createAccount();
    await spend(id, '5', '2026-03-10');

    const two = await queriesOf('from=2026-02-01&to=2026-03-31&granularity=month');
    const sixty = await queriesOf('from=2021-04-01&to=2026-03-31&granularity=month');

    expect([two.points, sixty.points]).toEqual([2, 60]);
    expect(sixty.queries).toBe(two.queries);
  });

  it.each([
    ['grouping by day', 'from=2026-03-01&to=2026-03-31&granularity=day'],
    ['a reversed range', 'from=2026-03-02&to=2026-03-01&granularity=week'],
    ['more than 500 points', 'from=1980-01-01&to=2026-01-01&granularity=month'],
    ['a missing granularity', 'from=2026-03-01&to=2026-03-31'],
  ])('answers 422 for %s', async (_, query) => {
    const res = await alice.json(`/api/analytics/net-worth-history?${query}`);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'validation_error', issues: [expect.any(Object)] });
  });

  it('needs a signed-in user', async () => {
    const res = await worker.fetch(
      new Request(`https://api.example.com/api/analytics/net-worth-history?${Q1}`),
      env as never,
      createExecutionContext(),
    );
    expect(res.status).toBe(401);
  });
});
