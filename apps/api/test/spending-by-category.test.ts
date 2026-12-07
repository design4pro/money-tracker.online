import Big from 'big.js';
import { beforeEach, describe, expect, it } from 'vitest';

import type { CategoryMonthlyDto, OverviewDto, SpendingByCategoryDto } from '@mt/shared';

import { fetchWorker, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) =>
  (await client.json('/api/accounts', { body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '0', ...body } }))
    .body;
const createCategory = async (client: Client, name: string, parentId?: string) =>
  (await client.json('/api/categories', { body: { name, color: '#ff0000', parentId } })).body as { id: string };
const post = (client: Client, body: Record<string, unknown>) => client.json('/api/transactions', { body });
const move =
  (type: 'income' | 'expense') =>
  (accountId: string, amount: string, time: string, extra = {}) =>
    post(alice, { accountId, type, amount, refAmount: amount, time, ...extra });
const spend = move('expense');
const earn = move('income');

const byMonth = (client: Client, month: string) =>
  client.json<SpendingByCategoryDto>(`/api/analytics/spending-by-category?month=${month}`);
const monthly = (client: Client, query: string) =>
  client.json<CategoryMonthlyDto>(`/api/analytics/spending-by-category/monthly?${query}`);
/** Saves the user's watched categories, the way the dashboard's picker does. */
const choose = async (client: Client, ids: string[] | null) => {
  const res = await client.json('/api/settings/preferences', { method: 'PATCH', body: { watchedCategoryIds: ids } });
  expect(res.status).toBe(200);
};
const overview = async (client: Client, month: string) =>
  (await client.json<OverviewDto>(`/api/analytics/overview?month=${month}&months=1`)).body;

/** February and March with refunds, a salary, an over-refunded category and spending without a category. */
async function seedTwoMonths() {
  const account = await createAccount(alice);
  const food = await createCategory(alice, 'Food');
  const cafe = await createCategory(alice, 'Cafe', food.id);
  const fun = await createCategory(alice, 'Fun');
  const gifts = await createCategory(alice, 'Gifts');
  await spend(account.id, '30', '2026-02-10T12:00:00.000Z', { categoryId: food.id });
  await spend(account.id, '4', '2026-02-11T12:00:00.000Z', { categoryId: cafe.id });
  await spend(account.id, '100', '2026-02-12T12:00:00.000Z', { categoryId: fun.id });
  await spend(account.id, '7', '2026-02-13T12:00:00.000Z');
  await spend(account.id, '60.5', '2026-03-05T12:00:00.000Z', { categoryId: food.id });
  await spend(account.id, '20', '2026-03-06T12:00:00.000Z', { categoryId: cafe.id });
  await spend(account.id, '15', '2026-03-31T23:59:59.000Z', { categoryId: fun.id });
  await spend(account.id, '3', '2026-03-07T12:00:00.000Z');
  await spend(account.id, '5', '2026-03-08T12:00:00.000Z', { categoryId: gifts.id });
  await earn(account.id, '10', '2026-03-09T12:00:00.000Z', { categoryId: food.id });
  await earn(account.id, '9', '2026-03-10T12:00:00.000Z', { categoryId: gifts.id });
  await earn(account.id, '1000', '2026-03-11T12:00:00.000Z');
  return { account, food, cafe, fun, gifts };
}

/** The exact sum of decimal strings, as a decimal string. */
const sumDecimals = (amounts: string[]) => amounts.reduce((total, amount) => total.plus(amount), new Big(0)).toString();

describe('spending by category with the previous month', () => {
  it('matches the Analytics overview row for row and totals the same, month after month', async () => {
    const { food, cafe, fun } = await seedTwoMonths();

    for (const month of ['2026-02', '2026-03', '2026-04']) {
      const body = (await byMonth(alice, month)).body;
      const analytics = await overview(alice, month);
      expect(
        body.categories.filter((c) => c.amount !== '0').map(({ categoryId, amount }) => ({ categoryId, amount })),
      ).toEqual(analytics.byCategory);
      expect(body.total).toBe(sumDecimals(analytics.byCategory.map((c) => c.amount)));
    }

    const march = (await byMonth(alice, '2026-03')).body;
    expect(march).toMatchObject({ month: '2026-03', previousMonth: '2026-02', total: '88.5', previousTotal: '141' });
    expect(march.categories).toEqual([
      { categoryId: food.id, amount: '50.5', previousAmount: '30' },
      { categoryId: cafe.id, amount: '20', previousAmount: '4' },
      { categoryId: fun.id, amount: '15', previousAmount: '100' },
      { categoryId: null, amount: '3', previousAmount: '7' },
    ]);
    const february = await overview(alice, '2026-02');
    expect(march.previousTotal).toBe(sumDecimals(february.byCategory.map((c) => c.amount)));
  });

  it('lists a category that was spent on only last month with amount 0, and none that is empty in both', async () => {
    const { fun, gifts } = await seedTwoMonths();
    const april = (await byMonth(alice, '2026-04')).body;
    expect(april.total).toBe('0');
    expect(april.previousTotal).toBe('88.5');
    expect(april.categories.find((c) => c.categoryId === fun.id)).toEqual({
      categoryId: fun.id,
      amount: '0',
      previousAmount: '15',
    });
    expect(april.categories.some((c) => c.categoryId === gifts.id)).toBe(false);
    // Nothing was spent on Gifts in either month once the refund is netted.
    expect((await byMonth(alice, '2026-03')).body.categories.some((c) => c.categoryId === gifts.id)).toBe(false);
  });

  it('gives a month without any earlier spending a previousAmount of 0', async () => {
    const { account, fun } = await seedTwoMonths();
    const travel = await createCategory(alice, 'Travel');
    await spend(account.id, '12', '2026-03-20T12:00:00.000Z', { categoryId: travel.id });
    const march = (await byMonth(alice, '2026-03')).body;
    expect(march.categories.find((c) => c.categoryId === travel.id)).toEqual({
      categoryId: travel.id,
      amount: '12',
      previousAmount: '0',
    });
    expect(march.categories.some((c) => c.categoryId === fun.id)).toBe(true);
  });

  it('counts the base-currency ref amount, a split across children by share, and nothing that is not statistics', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    const usd = await createAccount(alice);
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR' });
    const hidden = await createAccount(alice, { name: 'Hidden' });
    await alice.json(`/api/accounts/${hidden.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    const food = await createCategory(alice, 'Food');
    const cafe = await createCategory(alice, 'Cafe', food.id);
    const market = await createCategory(alice, 'Market', food.id);
    const time = '2026-03-10T12:00:00.000Z';

    // 10 EUR that were 12 USD on the day count as 12.
    await spend(eur.id, '10', time, { categoryId: food.id, refAmount: '12' });
    // 100 split 60/40 with a ref amount of 50 gives 30 and 20.
    const divided = (await spend(usd.id, '100', time, { refAmount: '50' })).body;
    await alice.json(`/api/transactions/${divided.id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: cafe.id, amount: '60' },
          { categoryId: market.id, amount: '40' },
        ],
      },
    });
    // None of these count.
    const trashed = (await spend(usd.id, '1', time, { categoryId: food.id })).body;
    await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' });
    await spend(usd.id, '2', time, { categoryId: food.id, isPlanned: true });
    const excluded = (await spend(usd.id, '4', time, { categoryId: food.id })).body;
    await alice.json('/api/transactions/bulk-update', { body: { ids: [excluded.id], excludeFromStats: true } });
    await alice.json('/api/transfers', {
      body: { fromAccountId: usd.id, toAccountId: eur.id, fromAmount: '8', toAmount: '8', refAmount: '8', time },
    });
    await spend(hidden.id, '32', time, { categoryId: food.id });

    const march = (await byMonth(alice, '2026-03')).body;
    expect(march.currencyCode).toBe('USD');
    expect(march.categories).toEqual([
      { categoryId: cafe.id, amount: '30', previousAmount: '0' },
      { categoryId: market.id, amount: '20', previousAmount: '0' },
      { categoryId: food.id, amount: '12', previousAmount: '0' },
    ]);
    expect(march.total).toBe('62');

    // Rolled up, the split's two children sit under Food with its own 12.
    await choose(alice, [food.id]);
    const series = (await monthly(alice, 'month=2026-03&months=2')).body;
    expect(series.categories).toEqual([
      {
        categoryId: food.id,
        series: [
          { month: '2026-02', amount: '0' },
          { month: '2026-03', amount: '62' },
        ],
      },
    ]);
  });

  it('keeps every user to their own data, answers 422 to a bad month and 401 without a session', async () => {
    await seedTwoMonths();
    expect((await byMonth(bob, '2026-03')).body).toMatchObject({ total: '0', previousTotal: '0', categories: [] });
    expect((await byMonth(alice, '2026-3')).status).toBe(422);
    expect((await alice.json('/api/analytics/spending-by-category?month=2026-13')).status).toBe(422);
    const anonymous = await fetchWorker('https://api.example.com/api/analytics/spending-by-category');
    expect(anonymous.status).toBe(401);
  });

  it('defaults to the current month', async () => {
    const body = (await alice.json<SpendingByCategoryDto>('/api/analytics/spending-by-category')).body;
    expect(body.month).toBe(new Date().toISOString().slice(0, 7));
  });
});

describe('monthly spending of categories', () => {
  it('rolls every root up, and each month adds up to the overview without the uncategorised row', async () => {
    const { food, fun } = await seedTwoMonths();
    const body = (await monthly(alice, 'month=2026-03&months=3')).body;
    expect(body.months).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(body.selection).toBe('top');
    expect(body.categories.map((c) => c.categoryId)).toEqual([fun.id, food.id]);

    const roots = [food.id, fun.id];
    await choose(alice, roots);
    const chosen = (await monthly(alice, 'month=2026-03&months=3')).body;
    expect(chosen.selection).toBe('chosen');
    for (const month of ['2026-02', '2026-03']) {
      const analytics = await overview(alice, month);
      const expected = sumDecimals(analytics.byCategory.filter((c) => c.categoryId !== null).map((c) => c.amount));
      const sum = sumDecimals(chosen.categories.map((c) => c.series.find((point) => point.month === month)!.amount));
      expect(sum).toBe(expected);
    }
  });

  it('adds children into their parent after clamping each, with every month present', async () => {
    const { food, cafe } = await seedTwoMonths();
    await choose(alice, [food.id, cafe.id]);
    const body = (await monthly(alice, 'month=2026-03&months=3')).body;
    expect(body.categories).toEqual([
      {
        categoryId: food.id,
        series: [
          { month: '2026-01', amount: '0' },
          { month: '2026-02', amount: '30' },
          { month: '2026-03', amount: '50.5' },
        ],
      },
      {
        categoryId: cafe.id,
        series: [
          { month: '2026-01', amount: '0' },
          { month: '2026-02', amount: '4' },
          { month: '2026-03', amount: '20' },
        ],
      },
    ]);
    // Without choosing Cafe, its spending goes to Food: 30 + 4, 50.5 + 20.
    await choose(alice, [food.id]);
    const parentOnly = (await monthly(alice, 'month=2026-03&months=3')).body;
    expect(parentOnly.categories[0]!.series.map((p) => p.amount)).toEqual(['0', '34', '70.5']);
  });

  it('chooses the five biggest roots in the window and leaves out uncategorised spending', async () => {
    const account = await createAccount(alice);
    const names = ['A', 'B', 'C', 'D', 'E', 'F'];
    const roots: Record<string, string> = {};
    for (const [i, name] of names.entries()) {
      roots[name] = (await createCategory(alice, name)).id;
      await spend(account.id, String(10 + i), '2026-03-05T12:00:00.000Z', { categoryId: roots[name] });
    }
    await spend(account.id, '999', '2026-03-06T12:00:00.000Z');
    const body = (await monthly(alice, 'month=2026-03')).body;
    expect(body.months).toHaveLength(6);
    expect(body.categories.map((c) => c.categoryId)).toEqual(['F', 'E', 'D', 'C', 'B'].map((n) => roots[n]));
    expect(body.categories.every((c) => c.series.length === 6)).toBe(true);
  });

  it('gives top an empty list and chosen a zero series when nothing was spent', async () => {
    const food = await createCategory(alice, 'Food');
    expect((await monthly(alice, 'month=2026-03')).body).toMatchObject({ selection: 'top', categories: [] });
    await choose(alice, [food.id]);
    const chosen = (await monthly(alice, 'month=2026-03&months=2')).body;
    expect(chosen.categories).toEqual([
      {
        categoryId: food.id,
        series: [
          { month: '2026-02', amount: '0' },
          { month: '2026-03', amount: '0' },
        ],
      },
    ]);
  });

  it('drops unknown and foreign ids, and never shows another user data', async () => {
    const account = await createAccount(alice);
    const food = await createCategory(alice, 'Food');
    const theirs = await createCategory(bob, 'Theirs');
    await spend(account.id, '9', '2026-03-05T12:00:00.000Z', { categoryId: food.id });
    await choose(alice, ['nope', theirs.id, food.id]);
    const body = (await monthly(alice, 'month=2026-03&months=2')).body;
    expect(body.categories.map((c) => c.categoryId)).toEqual([food.id]);
    expect(body.categories[0]!.series[1]!.amount).toBe('9');
    expect((await monthly(bob, 'month=2026-03')).body.categories).toEqual([]);
  });

  it('falls back to the top categories when every chosen category is gone, and keeps the stored order', async () => {
    const account = await createAccount(alice);
    const food = await createCategory(alice, 'Food');
    const fun = await createCategory(alice, 'Fun');
    const gone = await createCategory(alice, 'Gone');
    await spend(account.id, '9', '2026-03-05T12:00:00.000Z', { categoryId: food.id });
    await spend(account.id, '5', '2026-03-05T12:00:00.000Z', { categoryId: fun.id });

    await choose(alice, [fun.id, food.id]);
    const chosen = (await monthly(alice, 'month=2026-03&months=2')).body;
    expect(chosen.selection).toBe('chosen');
    expect(chosen.categories.map((c) => c.categoryId)).toEqual([fun.id, food.id]);

    await choose(alice, [gone.id]);
    await alice.request(`/api/categories/${gone.id}`, { method: 'DELETE' });
    const fallback = (await monthly(alice, 'month=2026-03&months=2')).body;
    expect(fallback.selection).toBe('top');
    expect(fallback.categories.map((c) => c.categoryId)).toEqual([food.id, fun.id]);
  });

  it('ignores a categoryIds query parameter', async () => {
    const account = await createAccount(alice);
    const food = await createCategory(alice, 'Food');
    const fun = await createCategory(alice, 'Fun');
    await spend(account.id, '9', '2026-03-05T12:00:00.000Z', { categoryId: food.id });
    await spend(account.id, '5', '2026-03-05T12:00:00.000Z', { categoryId: fun.id });
    const body = (await monthly(alice, `month=2026-03&months=2&categoryIds=${fun.id}`)).body;
    expect(body.selection).toBe('top');
    expect(body.categories.map((c) => c.categoryId)).toEqual([food.id, fun.id]);
  });

  it('answers 422 to bad queries and 401 without a session', async () => {
    expect((await monthly(alice, 'month=2026-3')).status).toBe(422);
    expect((await monthly(alice, 'months=1')).status).toBe(422);
    expect((await monthly(alice, 'months=25')).status).toBe(422);
    const anonymous = await fetchWorker('https://api.example.com/api/analytics/spending-by-category/monthly');
    expect(anonymous.status).toBe(401);
  });
});
