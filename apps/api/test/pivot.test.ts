import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { PivotDto, SpendingByCategoryDto } from '@mt/shared';

import worker from '../src/index';
import { countingD1, ORIGIN, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const create = async (path: string, body: Record<string, unknown>, client = alice) => {
  const res = await client.json<{ id: string }>(path, { body });
  expect(res.status).toBe(201);
  return res.body.id;
};
const createAccount = (body: Record<string, unknown> = {}, client = alice) =>
  create('/api/accounts', { name: 'Wallet', currencyCode: 'USD', initialBalance: '0', ...body }, client);
const category = (name: string, parentId?: string) =>
  create('/api/categories', { name, color: '#ff0000', ...(parentId && { parentId }) });
const move =
  (type: 'income' | 'expense') =>
  (accountId: string, amount: string, time: string, extra: Record<string, unknown> = {}, client = alice) =>
    create('/api/transactions', { accountId, type, amount, refAmount: amount, time, ...extra }, client);
const spend = move('expense');
const earn = move('income');
const pivot = async (query: string, client = alice) => {
  const res = await client.json<PivotDto>(`/api/analytics/pivot?${query}`);
  expect(res.status).toBe(200);
  return res.body;
};
const QUARTER = 'from=2026-01-01&to=2026-03-31&granularity=month';
const JAN = '2026-01-10T12:00:00.000Z';
const FEB = '2026-02-10T12:00:00.000Z';
const MAR = '2026-03-10T12:00:00.000Z';
const cells = (jan: string, feb: string, mar: string) => ({ '2026-01': jan, '2026-02': feb, '2026-03': mar });
const tag = (name: string) => create('/api/tags', { name, color: '#00ff00' });
const payee = (name: string) => create('/api/payees', { name });
const split = async (transactionId: string, splits: { categoryId: string | null; amount: string }[]) => {
  const res = await alice.json(`/api/transactions/${transactionId}/splits`, { method: 'PUT', body: { splits } });
  expect(res.status).toBe(200);
};
/** `[label, kind, Jan, Feb, Mar, total]` of every row, in order. */
const table = ({ rows }: PivotDto) => rows.map((row) => [row.label, row.kind, ...Object.values(row.values), row.total]);

describe('GET /analytics/pivot', () => {
  it('rolls category rows up to their root and sums them per month', async () => {
    const wallet = await createAccount();
    const food = await category('Food');
    const groceries = await category('Groceries', food);
    await spend(wallet, '10.10', JAN, { categoryId: food });
    await spend(wallet, '0.20', JAN, { categoryId: groceries });
    await spend(wallet, '7', MAR, { categoryId: groceries });
    await spend(wallet, '100', FEB);

    expect(await pivot(`${QUARTER}&rows=category&measure=expense`)).toEqual({
      currencyCode: null,
      columns: [
        { key: '2026-01', periodStart: '2026-01-01', periodEnd: '2026-01-31', label: 'Jan 2026' },
        { key: '2026-02', periodStart: '2026-02-01', periodEnd: '2026-02-28', label: 'Feb 2026' },
        { key: '2026-03', periodStart: '2026-03-01', periodEnd: '2026-03-31', label: 'Mar 2026' },
      ],
      rows: [
        {
          id: 'uncategorized',
          label: 'Uncategorized',
          color: null,
          parentId: null,
          kind: 'flat',
          values: cells('0', '100', '0'),
          total: '100',
        },
        {
          id: food,
          label: 'Food',
          color: '#ff0000',
          parentId: null,
          kind: 'flat',
          values: cells('10.3', '0', '7'),
          total: '17.3',
        },
      ],
      columnTotals: cells('10.3', '100', '7'),
      grandTotal: '117.3',
    });
  });

  it('totals every month the same as the Expenses structure', async () => {
    const wallet = await createAccount();
    const food = await category('Food');
    const groceries = await category('Groceries', food);
    const out = await category('Eating out', food);
    await spend(wallet, '10', JAN, { categoryId: groceries });
    // A refund larger than the month's spending in its own category takes nothing off the sibling.
    await earn(wallet, '25', JAN, { categoryId: out });
    await spend(wallet, '5', JAN, { categoryId: out });
    await earn(wallet, '1000', JAN);
    await spend(wallet, '3', JAN);
    await spend(wallet, '40', FEB, { categoryId: food });
    await earn(wallet, '15', FEB, { categoryId: food });

    const { columnTotals } = await pivot(`${QUARTER}&rows=category&measure=expense`);

    expect(columnTotals).toEqual(cells('13', '25', '0'));
    for (const [month, total] of Object.entries(columnTotals)) {
      const structure = await alice.json<SpendingByCategoryDto>(`/api/analytics/spending-by-category?month=${month}`);
      expect({ month, total }).toEqual({ month, total: structure.body.total });
    }
  });

  it('sums a parent category from what is on it directly and what is below it', async () => {
    const wallet = await createAccount();
    const food = await category('Food');
    const cafes = await category('Cafes', food);
    const coffee = await category('Coffee', cafes);
    const fun = await category('Fun');
    const games = await category('Games', fun);
    const rent = await category('Rent');
    await spend(wallet, '1', JAN, { categoryId: food });
    await spend(wallet, '20', FEB, { categoryId: cafes });
    await spend(wallet, '300', MAR, { categoryId: coffee });
    await spend(wallet, '5', JAN, { categoryId: games });
    await spend(wallet, '2', JAN, { categoryId: rent });
    await spend(wallet, '4', FEB);

    const body = await pivot(`${QUARTER}&rows=subcategory&measure=expense`);

    expect(table(body)).toEqual([
      ['Food', 'parent', '1', '20', '300', '321'],
      ['Coffee', 'child', '0', '0', '300', '300'],
      ['Cafes', 'child', '0', '20', '0', '20'],
      ['(direct)', 'child', '1', '0', '0', '1'],
      ['Fun', 'parent', '5', '0', '0', '5'],
      ['Games', 'child', '5', '0', '0', '5'],
      ['Uncategorized', 'flat', '0', '4', '0', '4'],
      ['Rent', 'flat', '2', '0', '0', '2'],
    ]);
    expect(body.rows.map((row) => [row.id, row.parentId])).toEqual([
      [food, null],
      [coffee, food],
      [cafes, food],
      [`${food}:direct`, food],
      [fun, null],
      [games, fun],
      ['uncategorized', null],
      [rent, null],
    ]);
    expect(body.columnTotals).toEqual(cells('8', '24', '300'));
    expect(body.grandTotal).toBe('332');
  });

  it('nets refunds in each cell, never below 0, and ignores income without a category', async () => {
    const wallet = await createAccount();
    const refunds = await category('Refunds');
    const shop = await payee('Shop');
    const trip = await tag('Trip');
    const both = { payeeId: shop, tagIds: [trip] };
    await spend(wallet, '10', JAN, { ...both, categoryId: refunds });
    await earn(wallet, '4', JAN, { ...both, categoryId: refunds });
    await spend(wallet, '3', FEB, { ...both, categoryId: refunds });
    await earn(wallet, '8', FEB, { ...both, categoryId: refunds });
    await spend(wallet, '5', MAR, { ...both, categoryId: refunds });
    await earn(wallet, '1000', MAR, both);

    for (const rows of ['category', 'subcategory', 'payee', 'tag']) {
      const body = await pivot(`${QUARTER}&rows=${rows}&measure=expense`);
      expect({ rows, values: body.rows.map((row) => row.values) }).toEqual({ rows, values: [cells('6', '0', '5')] });
      expect(body.columnTotals).toEqual(cells('6', '0', '5'));
      expect(body.grandTotal).toBe('11');
    }
    for (const rows of ['category', 'subcategory', 'payee', 'tag']) {
      const body = await pivot(`${QUARTER}&rows=${rows}&measure=income`);
      expect({ rows, totals: body.columnTotals }).toEqual({ rows, totals: cells('4', '8', '1000') });
      expect(body.grandTotal).toBe('1012');
    }
  });

  it('nets within each category, so a salary cancels no spending and a refund reduces its category', async () => {
    const wallet = await createAccount();
    const food = await category('Food');
    const salary = await category('Salary');
    const trip = await tag('Trip');
    const shop = await payee('Shop');
    await spend(wallet, '300', JAN, { categoryId: food, tagIds: [trip], payeeId: shop });
    await earn(wallet, '1000', JAN, { categoryId: salary });
    await spend(wallet, '50', JAN, { categoryId: food });
    await earn(wallet, '20', JAN, { categoryId: food });
    const of = (rows: string) => pivot(`${QUARTER}&rows=${rows}&measure=expense`);

    const byTag = await of('tag');
    expect(table(byTag)).toEqual([
      ['Trip', 'flat', '300', '0', '0', '300'],
      ['No tag', 'flat', '30', '0', '0', '30'],
    ]);
    expect(byTag.columnTotals).toEqual((await of('category')).columnTotals);
    expect(byTag.columnTotals).toEqual(cells('330', '0', '0'));
    expect(byTag.grandTotal).toBe('330');

    const byPayee = await of('payee');
    expect(table(byPayee)).toEqual([
      ['Shop', 'flat', '300', '0', '0', '300'],
      ['No payee', 'flat', '30', '0', '0', '30'],
    ]);
    expect(byPayee.columnTotals).toEqual(cells('330', '0', '0'));

    const structure = await alice.json<SpendingByCategoryDto>('/api/analytics/spending-by-category?month=2026-01');
    expect(structure.body.total).toBe('330');
  });

  it('nets the payee column total within each category, so a refund with another payee lowers it', async () => {
    const wallet = await createAccount();
    const food = await category('Food');
    const shop = await payee('Shop');
    await spend(wallet, '100', JAN, { categoryId: food, payeeId: shop });
    await earn(wallet, '20', JAN, { categoryId: food });

    const byPayee = await pivot(`${QUARTER}&rows=payee&measure=expense`);
    const byCategory = await pivot(`${QUARTER}&rows=category&measure=expense`);

    expect(table(byPayee)).toEqual([['Shop', 'flat', '100', '0', '0', '100']]);
    expect(byPayee.columnTotals).toEqual(cells('80', '0', '0'));
    expect(byPayee.columnTotals).toEqual(byCategory.columnTotals);
    expect(byPayee.grandTotal).toBe('80');
    expect(byPayee.grandTotal).toBe(byCategory.grandTotal);
  });

  it('puts split shares on their categories and the whole transaction on its payee and tags', async () => {
    const wallet = await createAccount();
    const food = await category('Food');
    const home = await category('Home');
    const shop = await payee('Shop');
    const trip = await tag('Trip');
    // 100 split 60/40 with a ref amount of 50.
    const bought = await spend(wallet, '100', JAN, { refAmount: '50', payeeId: shop, tagIds: [trip] });
    await split(bought, [
      { categoryId: food, amount: '60' },
      { categoryId: home, amount: '40' },
    ]);
    await spend(wallet, '7', FEB);
    const rowsOf = async (rows: string) => table(await pivot(`${QUARTER}&rows=${rows}&measure=expense`));

    expect(await rowsOf('category')).toEqual([
      ['Food', 'flat', '30', '0', '0', '30'],
      ['Home', 'flat', '20', '0', '0', '20'],
      ['Uncategorized', 'flat', '0', '7', '0', '7'],
    ]);
    expect(await rowsOf('payee')).toEqual([
      ['Shop', 'flat', '50', '0', '0', '50'],
      ['No payee', 'flat', '0', '7', '0', '7'],
    ]);
    expect(await rowsOf('tag')).toEqual([
      ['Trip', 'flat', '50', '0', '0', '50'],
      ['No tag', 'flat', '0', '7', '0', '7'],
    ]);
  });

  it('counts a transaction under each of its tags but once in the totals', async () => {
    const wallet = await createAccount();
    const trip = await tag('Trip');
    const work = await tag('Work');
    await spend(wallet, '10', JAN, { tagIds: [trip, work] });
    await spend(wallet, '2', JAN, { tagIds: [work] });
    await spend(wallet, '1', FEB);

    const body = await pivot(`${QUARTER}&rows=tag&measure=expense`);

    expect(body.rows.map((row) => [row.id, row.label, row.color, row.total])).toEqual([
      [work, 'Work', '#00ff00', '12'],
      [trip, 'Trip', '#00ff00', '10'],
      ['no-tag', 'No tag', null, '1'],
    ]);
    expect(body.columnTotals).toEqual(cells('12', '1', '0'));
    expect(body.grandTotal).toBe('13');
  });

  it.each([
    ['week', 'from=2026-03-02&to=2026-03-15', ['2026-03-02', '2026-03-09'], ['0', '9']],
    ['quarter', 'from=2026-01-01&to=2026-06-30', ['2026-Q1', '2026-Q2'], ['9', '0']],
    ['year', 'from=2025-01-01&to=2026-12-31', ['2025', '2026'], ['0', '9']],
  ])('has a column for each %s', async (granularity, range, keys, totals) => {
    await spend(await createAccount(), '9', MAR);

    const body = await pivot(`${range}&granularity=${granularity}&rows=payee&measure=expense`);

    expect(body.columns.map((column) => column.key)).toEqual(keys);
    expect(keys.map((key) => body.columnTotals[key])).toEqual(totals);
    expect(body.rows[0]).toMatchObject({ id: 'no-payee', color: null, total: '9' });
  });

  it.each(['category', 'subcategory', 'payee', 'tag'])(
    'answers zeros and no %s rows for a range with nothing in it',
    async (rows) => {
      for (const measure of ['expense', 'income']) {
        const body = await pivot(`${QUARTER}&rows=${rows}&measure=${measure}`);

        expect(body.rows).toEqual([]);
        expect(body.columnTotals).toEqual(cells('0', '0', '0'));
        expect(body.grandTotal).toBe('0');
      }
    },
  );

  it('counts ref amounts and nothing that is not statistics', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    const usd = await createAccount();
    const eur = await createAccount({ name: 'Euro', currencyCode: 'EUR' });
    const hidden = await createAccount({ name: 'Hidden' });
    const excludedAccount = await alice.json(`/api/accounts/${hidden}`, {
      method: 'PATCH',
      body: { excludeFromStats: true },
    });
    expect(excludedAccount.status).toBe(200);
    // 10 EUR that were 12 USD on the day count as 12.
    await spend(eur, '10', JAN, { refAmount: '12' });
    const trashed = await spend(usd, '1', JAN);
    expect((await alice.json(`/api/transactions/${trashed}/trash`, { method: 'POST' })).status).toBeLessThan(300);
    await spend(usd, '2', JAN, { isPlanned: true });
    const excluded = await spend(usd, '4', JAN);
    const marked = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [excluded], excludeFromStats: true },
    });
    expect(marked.status).toBe(200);
    const transfer = await alice.json('/api/transfers', {
      body: { fromAccountId: usd, toAccountId: eur, fromAmount: '8', toAmount: '8', refAmount: '8', time: JAN },
    });
    expect(transfer.status).toBe(201);
    await spend(hidden, '32', JAN);

    const body = await pivot(`${QUARTER}&rows=category&measure=expense`);

    expect(body.currencyCode).toBe('USD');
    expect(body.columnTotals).toEqual(cells('12', '0', '0'));
  });

  it("shows nothing of another user's figures or names", async () => {
    const wallet = await createAccount();
    const food = await category('Food');
    const shop = await payee('Shop');
    const trip = await tag('Trip');
    await spend(wallet, '10', JAN, { categoryId: food, payeeId: shop, tagIds: [trip] });

    for (const rows of ['category', 'subcategory', 'payee', 'tag']) {
      const body = await pivot(`${QUARTER}&rows=${rows}&measure=expense`, bob);
      expect(body.rows).toEqual([]);
      expect(body.grandTotal).toBe('0');
    }
  });

  it('narrows to the counted accounts in accountIds', async () => {
    const wallet = await createAccount();
    const bank = await createAccount({ name: 'Bank' });
    const theirs = await createAccount({}, bob);
    await spend(wallet, '1', JAN);
    await spend(bank, '2', JAN);
    await spend(theirs, '16', JAN, {}, bob);
    const totalOf = async (...ids: string[]) =>
      (await pivot(`${QUARTER}&rows=category&measure=expense&accountIds=${ids.join(',')}`)).grandTotal;

    expect(await totalOf(bank)).toBe('2');
    expect(await totalOf(wallet, bank, theirs)).toBe('3');
    expect(await totalOf(theirs)).toBe('0');
  });

  /** The D1 queries one pivot request makes. */
  const queriesOf = async (query: string) => {
    const { d1, counter } = countingD1(env.DB);
    const ctx = createExecutionContext();
    const request = new Request(`https://api.example.com/api/analytics/pivot?${query}`, {
      headers: { cookie: alice.cookie, origin: ORIGIN },
    });
    const res = await worker.fetch(request, { ...env, DB: d1 } as never, ctx);
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(200);
    const { columns } = await res.json<PivotDto>();
    return { columns: columns.length, queries: counter.queries };
  };

  it.each(['category', 'subcategory', 'payee', 'tag'])(
    'makes as many D1 queries for 120 columns of %s rows as for 1',
    async (rows) => {
      await spend(await createAccount(), '5', MAR, { tagIds: [await tag('Trip')] });
      const query = `to=2026-03-31&granularity=month&rows=${rows}&measure=expense`;

      const one = await queriesOf(`from=2026-03-01&${query}`);
      const many = await queriesOf(`from=2016-04-01&${query}`);

      expect([one.columns, many.columns]).toEqual([1, 120]);
      expect(many.queries).toBe(one.queries);
    },
  );

  it('refuses more than 120 columns and asks for a coarser granularity', async () => {
    const res = await alice.json(
      '/api/analytics/pivot?from=2016-03-01&to=2026-03-31&granularity=month&rows=category&measure=expense',
    );

    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      error: 'validation_error',
      issues: [
        {
          path: ['granularity'],
          message: 'the range has more than 120 buckets by month; pick a coarser granularity or a shorter range',
        },
      ],
    });
  });

  it.each([
    ['a reversed range', 'from=2026-03-02&to=2026-03-01&granularity=week&rows=category&measure=expense'],
    ['grouping by day', 'from=2026-03-01&to=2026-03-31&granularity=day&rows=category&measure=expense'],
    ['unknown rows', `${QUARTER}&rows=account&measure=expense`],
    ['an unknown measure', `${QUARTER}&rows=category&measure=net`],
    ['missing rows', `${QUARTER}&measure=expense`],
  ])('answers 422 for %s', async (_, query) => {
    const res = await alice.json(`/api/analytics/pivot?${query}`);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'validation_error', issues: [expect.any(Object)] });
  });

  it('needs a signed-in user', async () => {
    const res = await worker.fetch(
      new Request(`https://api.example.com/api/analytics/pivot?${QUARTER}&rows=category&measure=expense`),
      env as never,
      createExecutionContext(),
    );
    expect(res.status).toBe(401);
  });
});
