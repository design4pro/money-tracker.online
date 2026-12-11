import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { SpendingByCategoryDto, SpendingByCategoryRangeDto } from '@mt/shared';

import worker from '../src/index';
import { countingD1, fetchWorker, ORIGIN, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await client.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '0', ...body },
  });
  expect(res.status).toBe(201);
  return res.body as { id: string };
};
const createCategory = async (client: Client, name: string) => {
  const res = await client.json('/api/categories', { body: { name, color: '#ff0000' } });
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
const byRange = async (query: string, client = alice) => {
  const res = await client.json<SpendingByCategoryRangeDto>(`/api/analytics/spending-by-category?${query}`);
  expect(res.status).toBe(200);
  return res.body;
};

const MARCH = 'from=2026-03-01&to=2026-03-31';
const time = '2026-03-10T12:00:00.000Z';
/** The D1 queries one request for a range makes. */
const queriesOf = async (query: string) => {
  const { d1, counter } = countingD1(env.DB);
  const ctx = createExecutionContext();
  const request = new Request(`https://api.example.com/api/analytics/spending-by-category?${query}`, {
    headers: { cookie: alice.cookie, origin: ORIGIN },
  });
  const res = await worker.fetch(request, { ...env, DB: d1 } as never, ctx);
  await waitOnExecutionContext(ctx);
  expect(res.status).toBe(200);
  return counter.queries;
};

describe('GET /analytics/spending-by-category over a report range', () => {
  it('gives net spending per category, compared with the whole months before', async () => {
    const { id } = await createAccount(alice);
    const food = await createCategory(alice, 'Food');
    const fun = await createCategory(alice, 'Fun');
    await spend(id, '60.5', '2026-01-01T00:00:00.000Z', { categoryId: food.id });
    await spend(id, '20', '2026-03-31T23:59:59.999Z', { categoryId: food.id });
    // A refund in a later month of the range nets into the category; a salary is not a refund.
    await earn(id, '10', '2026-02-15T12:00:00.000Z', { categoryId: food.id });
    await earn(id, '1000', '2026-02-15T12:00:00.000Z');
    await spend(id, '3', '2026-02-15T12:00:00.000Z');
    await spend(id, '30', '2025-10-01T00:00:00.000Z', { categoryId: food.id });
    await spend(id, '100', '2025-12-31T23:59:59.999Z', { categoryId: fun.id });
    // Outside both ranges.
    await spend(id, '7', '2025-09-30T23:59:59.999Z', { categoryId: food.id });
    await spend(id, '7', '2026-04-01T00:00:00.000Z', { categoryId: food.id });

    expect(await byRange('from=2026-01-01&to=2026-03-31')).toEqual({
      from: '2026-01-01',
      to: '2026-03-31',
      previousFrom: '2025-10-01',
      previousTo: '2025-12-31',
      currencyCode: null,
      total: '73.5',
      previousTotal: '130',
      categories: [
        { categoryId: food.id, amount: '70.5', previousAmount: '30' },
        { categoryId: null, amount: '3', previousAmount: '0' },
        { categoryId: fun.id, amount: '0', previousAmount: '100' },
      ],
    });
  });

  it.each([
    ['month with a range', 'month=2026-03&from=2026-03-01&to=2026-03-31'],
    ['month with only from', 'month=2026-03&from=2026-03-01'],
    ['month with only to', 'month=2026-03&to=2026-03-31'],
    ['from without to', 'from=2026-03-01'],
    ['to without from', 'to=2026-03-31'],
    ['a reversed range', 'from=2026-03-02&to=2026-03-01'],
    ['a range over more than 500 calendar years', 'from=1526-12-31&to=2026-01-01'],
    ['a day that does not exist', 'from=2026-02-30&to=2026-03-31'],
  ])('answers 422 for %s', async (_, query) => {
    const res = await alice.json(`/api/analytics/spending-by-category?${query}`);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'validation_error', issues: [expect.any(Object)] });
  });

  it('takes a range over 500 calendar years', async () => {
    expect((await byRange('from=1527-01-01&to=2026-12-31')).total).toBe('0');
  });

  it('gives a whole month the same figures and comparison as the month call', async () => {
    const { id } = await createAccount(alice);
    const food = await createCategory(alice, 'Food');
    const fun = await createCategory(alice, 'Fun');
    await spend(id, '30', '2026-02-01T00:00:00.000Z', { categoryId: food.id });
    await spend(id, '100', '2026-02-28T23:59:59.999Z', { categoryId: fun.id });
    await spend(id, '60.5', '2026-03-01T00:00:00.000Z', { categoryId: food.id });
    await spend(id, '3', '2026-03-31T23:59:59.999Z');
    await earn(id, '10', '2026-03-09T12:00:00.000Z', { categoryId: food.id });
    // March has 31 days and February 28: a day count would reach back into January.
    await spend(id, '7', '2026-01-31T23:59:59.999Z', { categoryId: food.id });

    const { month, previousMonth, ...figures } = (
      await alice.json<SpendingByCategoryDto>('/api/analytics/spending-by-category?month=2026-03')
    ).body;
    const { from, to, previousFrom, previousTo, ...overRange } = await byRange('from=2026-03-01&to=2026-03-31');

    expect([month, previousMonth]).toEqual(['2026-03', '2026-02']);
    expect([from, to, previousFrom, previousTo]).toEqual(['2026-03-01', '2026-03-31', '2026-02-01', '2026-02-28']);
    expect(overRange).toEqual(figures);
    expect(figures).toMatchObject({ total: '53.5', previousTotal: '130' });
  });

  it('compares a range that is not whole months with as many days before it', async () => {
    const { id } = await createAccount(alice);
    await spend(id, '1', '2026-03-10T00:00:00.000Z');
    await spend(id, '2', '2026-03-19T23:59:59.999Z');
    await spend(id, '10', '2026-02-28T00:00:00.000Z');
    await spend(id, '20', '2026-03-09T23:59:59.999Z');
    await spend(id, '500', '2026-02-27T23:59:59.999Z');

    expect(await byRange('from=2026-03-10&to=2026-03-19')).toMatchObject({
      previousFrom: '2026-02-28',
      previousTo: '2026-03-09',
      total: '3',
      previousTotal: '30',
    });
  });

  it('counts ref amounts and split shares, and nothing that is not statistics', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    const usd = await createAccount(alice);
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR' });
    const hidden = await createAccount(alice, { name: 'Hidden' });
    const excludedAccount = await alice.json(`/api/accounts/${hidden.id}`, {
      method: 'PATCH',
      body: { excludeFromStats: true },
    });
    expect(excludedAccount.status).toBe(200);
    const food = await createCategory(alice, 'Food');
    const cafe = await createCategory(alice, 'Cafe');
    const market = await createCategory(alice, 'Market');

    // 10 EUR that were 12 USD on the day count as 12.
    await spend(eur.id, '10', time, { categoryId: food.id, refAmount: '12' });
    // 100 split 60/40 with a ref amount of 50 gives 30 and 20.
    const divided = await spend(usd.id, '100', time, { refAmount: '50' });
    const split = await alice.json(`/api/transactions/${divided.id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: cafe.id, amount: '60' },
          { categoryId: market.id, amount: '40' },
        ],
      },
    });
    expect(split.status).toBe(200);
    // None of these count.
    const trashed = await spend(usd.id, '1', time, { categoryId: food.id });
    expect((await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBeLessThan(300);
    await spend(usd.id, '2', time, { categoryId: food.id, isPlanned: true });
    const excluded = await spend(usd.id, '4', time, { categoryId: food.id });
    const marked = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [excluded.id], excludeFromStats: true },
    });
    expect(marked.status).toBe(200);
    const transfer = await alice.json('/api/transfers', {
      body: { fromAccountId: usd.id, toAccountId: eur.id, fromAmount: '8', toAmount: '8', refAmount: '8', time },
    });
    expect(transfer.status).toBe(201);
    await spend(hidden.id, '32', time, { categoryId: food.id });

    expect(await byRange(MARCH)).toMatchObject({
      currencyCode: 'USD',
      total: '62',
      categories: [
        { categoryId: cafe.id, amount: '30', previousAmount: '0' },
        { categoryId: market.id, amount: '20', previousAmount: '0' },
        { categoryId: food.id, amount: '12', previousAmount: '0' },
      ],
    });
  });

  it('answers zeros and no categories for a range with nothing in it', async () => {
    expect(await byRange(MARCH)).toMatchObject({ total: '0', previousTotal: '0', categories: [] });
  });

  it("shows nothing of another user's figures", async () => {
    const { id } = await createAccount(alice);
    await spend(id, '40', time);
    await spend(id, '50', '2026-02-10T12:00:00.000Z');
    const bob = await signUp('bob@example.com');

    expect(await byRange(MARCH, bob)).toMatchObject({ total: '0', previousTotal: '0', categories: [] });
  });

  it('makes as many D1 queries for five years as for one day', async () => {
    const { id } = await createAccount(alice);
    await spend(id, '5', time);

    const day = await queriesOf('from=2026-03-10&to=2026-03-10');
    const years = await queriesOf('from=2021-04-01&to=2026-03-31');

    expect(years).toBe(day);
  });

  it('needs a signed-in user', async () => {
    const res = await fetchWorker(`https://api.example.com/api/analytics/spending-by-category?${MARCH}`);

    expect(res.status).toBe(401);
  });
});
