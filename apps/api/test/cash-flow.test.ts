import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { CashFlowDto, OverviewDto } from '@mt/shared';

import worker from '../src/index';
import { countingD1, ORIGIN, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await client.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '0', ...body },
  });
  expect(res.status).toBe(201);
  return res.body as { id: string };
};
const move =
  (type: 'income' | 'expense') =>
  async (accountId: string, amount: string, time: string, extra: Record<string, unknown> = {}, client = alice) => {
    const res = await client.json('/api/transactions', {
      body: { accountId, type, amount, refAmount: amount, time, ...extra },
    });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };
const spend = move('expense');
const earn = move('income');
const cashFlow = async (query: string, client = alice) => {
  const res = await client.json<CashFlowDto>(`/api/analytics/cash-flow?${query}`);
  expect(res.status).toBe(200);
  return res.body;
};
const MARCH = 'from=2026-03-01&to=2026-03-31&granularity=month';
const time = '2026-03-10T12:00:00.000Z';
const NOTHING = { income: '0', expense: '0', net: '0', savingsRate: null };
const exclude = async (accountId: string) => {
  const res = await alice.json(`/api/accounts/${accountId}`, { method: 'PATCH', body: { excludeFromStats: true } });
  expect(res.status).toBe(200);
};
/** The D1 queries one cash flow request makes. */
const queriesOf = async (query: string) => {
  const { d1, counter } = countingD1(env.DB);
  const ctx = createExecutionContext();
  const request = new Request(`https://api.example.com/api/analytics/cash-flow?${query}`, {
    headers: { cookie: alice.cookie, origin: ORIGIN },
  });
  const res = await worker.fetch(request, { ...env, DB: d1 } as never, ctx);
  await waitOnExecutionContext(ctx);
  expect(res.status).toBe(200);
  const { periods } = await res.json<CashFlowDto>();
  return { buckets: periods.length, queries: counter.queries };
};

describe('GET /analytics/cash-flow', () => {
  it('gives each bucket and the whole range, compared with the whole months before', async () => {
    const { id } = await createAccount(alice);
    await earn(id, '1000', '2026-01-01T00:00:00.000Z');
    await spend(id, '250.10', '2026-01-31T23:59:59.999Z');
    await spend(id, '0.20', '2026-03-31T23:59:59.999Z');
    await earn(id, '500', '2025-10-01T00:00:00.000Z');
    await spend(id, '600', '2025-12-31T23:59:59.999Z');
    // Outside both ranges.
    await spend(id, '7', '2025-09-30T23:59:59.999Z');
    await spend(id, '7', '2026-04-01T00:00:00.000Z');

    expect(await cashFlow('from=2026-01-01&to=2026-03-31&granularity=month')).toEqual({
      from: '2026-01-01',
      to: '2026-03-31',
      granularity: 'month',
      currencyCode: null,
      periods: [
        { periodStart: '2026-01-01', periodEnd: '2026-01-31', income: '1000', expense: '250.1', net: '749.9' },
        { periodStart: '2026-02-01', periodEnd: '2026-02-28', income: '0', expense: '0', net: '0' },
        { periodStart: '2026-03-01', periodEnd: '2026-03-31', income: '0', expense: '0.2', net: '-0.2' },
      ],
      totals: { income: '1000', expense: '250.3', net: '749.7', savingsRate: 75 },
      previousFrom: '2025-10-01',
      previousTo: '2025-12-31',
      previousTotals: { income: '500', expense: '600', net: '-100', savingsRate: -20 },
    });
  });

  it('compares a range that is not whole months with as many days before it', async () => {
    const { id } = await createAccount(alice);
    await earn(id, '3', '2026-03-10T00:00:00.000Z');
    await spend(id, '2', '2026-03-19T23:59:59.999Z');
    await earn(id, '40', '2026-02-28T00:00:00.000Z');
    await spend(id, '10', '2026-03-09T23:59:59.999Z');
    await spend(id, '500', '2026-02-27T23:59:59.999Z');

    const body = await cashFlow('from=2026-03-10&to=2026-03-19&granularity=week');

    expect(body.periods).toEqual([
      { periodStart: '2026-03-10', periodEnd: '2026-03-15', income: '3', expense: '0', net: '3' },
      { periodStart: '2026-03-16', periodEnd: '2026-03-19', income: '0', expense: '2', net: '-2' },
    ]);
    expect(body.totals).toEqual({ income: '3', expense: '2', net: '1', savingsRate: 33.3 });
    expect(body).toMatchObject({ previousFrom: '2026-02-28', previousTo: '2026-03-09' });
    expect(body.previousTotals).toEqual({ income: '40', expense: '10', net: '30', savingsRate: 75 });
  });

  it('has no savings rate without income', async () => {
    const { id } = await createAccount(alice);
    await spend(id, '5', time);

    expect((await cashFlow(MARCH)).totals).toEqual({ income: '0', expense: '5', net: '-5', savingsRate: null });
  });

  it('answers zeros for a range with nothing in it', async () => {
    const body = await cashFlow(MARCH);

    expect(body.periods).toEqual([
      { periodStart: '2026-03-01', periodEnd: '2026-03-31', income: '0', expense: '0', net: '0' },
    ]);
    expect(body.totals).toEqual(NOTHING);
    expect(body.previousTotals).toEqual(NOTHING);
  });

  it('counts ref amounts and a split once, and nothing that is not statistics', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    const usd = await createAccount(alice);
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR' });
    const hidden = await createAccount(alice, { name: 'Hidden' });
    await exclude(hidden.id);

    // 10 EUR that were 12 USD on the day count as 12.
    await spend(eur.id, '10', time, { refAmount: '12' });
    // 100 split 60/40 with a ref amount of 50 counts as 50.
    const divided = await spend(usd.id, '100', time, { refAmount: '50' });
    const food = (await alice.json('/api/categories', { body: { name: 'Food', color: '#ff0000' } })).body;
    const split = await alice.json(`/api/transactions/${divided.id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: food.id, amount: '60' },
          { categoryId: null, amount: '40' },
        ],
      },
    });
    expect(split.status).toBe(200);
    // None of these count.
    const trashed = await spend(usd.id, '1', time);
    expect((await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBeLessThan(300);
    await spend(usd.id, '2', time, { isPlanned: true });
    const excluded = await earn(usd.id, '4', time);
    const marked = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [excluded.id], excludeFromStats: true },
    });
    expect(marked.status).toBe(200);
    const transfer = await alice.json('/api/transfers', {
      body: { fromAccountId: usd.id, toAccountId: eur.id, fromAmount: '8', toAmount: '8', refAmount: '8', time },
    });
    expect(transfer.status).toBe(201);
    await spend(hidden.id, '32', time);

    const body = await cashFlow(MARCH);

    expect(body.currencyCode).toBe('USD');
    expect(body.totals).toEqual({ income: '0', expense: '62', net: '-62', savingsRate: null });
  });

  it("shows nothing of another user's figures", async () => {
    const { id } = await createAccount(alice);
    await earn(id, '100', time);
    await spend(id, '40', '2026-02-10T12:00:00.000Z');

    const body = await cashFlow(MARCH, bob);

    expect(body.totals).toEqual(NOTHING);
    expect(body.previousTotals).toEqual(NOTHING);
  });

  it('narrows to the counted accounts in accountIds and ignores excluded and foreign ones', async () => {
    const wallet = await createAccount(alice);
    const bank = await createAccount(alice, { name: 'Bank' });
    const other = await createAccount(alice, { name: 'Other' });
    const hidden = await createAccount(alice, { name: 'Hidden' });
    const theirs = await createAccount(bob);
    await spend(wallet.id, '1', time);
    await spend(bank.id, '2', time);
    await spend(other.id, '4', time);
    await spend(hidden.id, '8', time);
    await spend(theirs.id, '16', time, {}, bob);
    await exclude(hidden.id);
    const expenseOf = async (...ids: string[]) =>
      (await cashFlow(`${MARCH}&accountIds=${ids.join(',')}`)).totals.expense;

    expect(await expenseOf(wallet.id)).toBe('1');
    expect(await expenseOf(wallet.id, bank.id)).toBe('3');
    expect(await expenseOf(wallet.id, hidden.id, theirs.id)).toBe('1');
    expect(await expenseOf(hidden.id, theirs.id)).toBe('0');
    // More ids than D1 takes as bound parameters.
    expect(await expenseOf(...Array.from({ length: 150 }, (_, i) => `unknown-${i}`), bank.id)).toBe('2');
  });

  it('totals every single month the same as the Analytics overview', async () => {
    const { id } = await createAccount(alice);
    await earn(id, '1000.000000000000000001', '2026-01-01T00:00:00.000Z');
    await spend(id, '0.1', '2026-01-31T23:59:59.999Z');
    await spend(id, '0.2', '2026-02-01T00:00:00.000Z');
    await earn(id, '7', '2026-02-28T23:59:59.999Z');
    await spend(id, '9', '2026-03-31T23:59:59.999Z');

    for (const [month, lastDay] of [
      ['2026-01', '31'],
      ['2026-02', '28'],
      ['2026-03', '31'],
      ['2026-04', '30'],
    ]) {
      const { totals } = await cashFlow(`from=${month}-01&to=${month}-${lastDay}&granularity=month`);
      const overview = (await alice.json<OverviewDto>(`/api/analytics/overview?month=${month}&months=1`)).body;
      const { income, expense, net } = totals;
      expect({ month, income, expense, net }).toEqual(overview.totals);
    }
  });

  it('makes as many D1 queries for 60 buckets as for 1', async () => {
    const { id } = await createAccount(alice);
    await spend(id, '5', time);

    const one = await queriesOf(MARCH);
    const sixty = await queriesOf('from=2021-04-01&to=2026-03-31&granularity=month');

    expect([one.buckets, sixty.buckets]).toEqual([1, 60]);
    expect(sixty.queries).toBe(one.queries);
  });

  it.each([
    ['a reversed range', 'from=2026-03-02&to=2026-03-01&granularity=day'],
    ['more than 366 days by day', 'from=2025-01-01&to=2026-01-02&granularity=day'],
    ['more than 500 buckets', 'from=1980-01-01&to=2026-01-01&granularity=month'],
    ['a missing granularity', 'from=2026-03-01&to=2026-03-31'],
  ])('answers 422 for %s', async (_, query) => {
    const res = await alice.json(`/api/analytics/cash-flow?${query}`);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'validation_error', issues: [expect.any(Object)] });
  });

  it('takes 366 days by day', async () => {
    expect((await cashFlow('from=2025-01-01&to=2026-01-01&granularity=day')).periods).toHaveLength(366);
  });

  it('needs a signed-in user', async () => {
    const res = await worker.fetch(
      new Request(`https://api.example.com/api/analytics/cash-flow?${MARCH}`),
      env as never,
      createExecutionContext(),
    );
    expect(res.status).toBe(401);
  });
});
