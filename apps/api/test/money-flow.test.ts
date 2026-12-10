import Big from 'big.js';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { CashFlowDto, MoneyFlowDto } from '@mt/shared';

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
const createCategory = async (name: string, parentId?: string) => {
  const res = await alice.json('/api/categories', { body: { name, color: '#ff0000', parentId } });
  expect(res.status).toBe(201);
  return res.body as { id: string };
};
const move =
  (type: 'income' | 'expense') =>
  async (accountId: string, amount: string, extra: Record<string, unknown> = {}, client = alice) => {
    const res = await client.json('/api/transactions', {
      body: { accountId, type, amount, refAmount: amount, time: '2026-03-10T12:00:00.000Z', ...extra },
    });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };
const spend = move('expense');
const earn = move('income');
const split = async (transactionId: string, splits: { categoryId: string | null; amount: string }[]) => {
  const res = await alice.json(`/api/transactions/${transactionId}/splits`, { method: 'PUT', body: { splits } });
  expect(res.status).toBe(200);
};
const exclude = async (accountId: string) => {
  const res = await alice.json(`/api/accounts/${accountId}`, { method: 'PATCH', body: { excludeFromStats: true } });
  expect(res.status).toBe(200);
};

const MARCH = 'from=2026-03-01&to=2026-03-31';
const moneyFlow = async (query = MARCH, client = alice) => {
  const res = await client.json<MoneyFlowDto>(`/api/analytics/money-flow?${query}`);
  expect(res.status).toBe(200);
  return res.body;
};
const amountsById = (flow: MoneyFlowDto) => Object.fromEntries(flow.nodes.map((node) => [node.id, node.amount]));
const sum = (flow: MoneyFlowDto, ...kinds: string[]) =>
  flow.nodes.filter((node) => kinds.includes(node.kind)).reduce((total, node) => total.plus(node.amount), new Big(0));
const NOTHING = { income: '0', expense: '0', saved: '0', deficit: '0', nodes: [], links: [] };

/** The D1 queries one money flow request makes. */
const queriesOf = async (query: string) => {
  const { d1, counter } = countingD1(env.DB);
  const ctx = createExecutionContext();
  const request = new Request(`https://api.example.com/api/analytics/money-flow?${query}`, {
    headers: { cookie: alice.cookie, origin: ORIGIN },
  });
  const res = await worker.fetch(request, { ...env, DB: d1 } as never, ctx);
  await waitOnExecutionContext(ctx);
  expect(res.status).toBe(200);
  return counter.queries;
};

describe('GET /analytics/money-flow', () => {
  it('flows the income of the range through root categories to what was saved', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
    const { id } = await createAccount(alice);
    const salary = await createCategory('Salary');
    const food = await createCategory('Food');
    const groceries = await createCategory('Groceries', food.id);
    await earn(id, '1000', { categoryId: salary.id, time: '2026-03-01T00:00:00.000Z' });
    await spend(id, '250.10', { categoryId: groceries.id, time: '2026-03-31T23:59:59.999Z' });
    // Outside the range.
    await spend(id, '7', { time: '2026-02-28T23:59:59.999Z' });
    await spend(id, '7', { time: '2026-04-01T00:00:00.000Z' });

    expect(await moneyFlow()).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
      currencyCode: 'USD',
      income: '1000',
      expense: '250.1',
      saved: '749.9',
      deficit: '0',
      nodes: [
        {
          id: `source:${salary.id}`,
          kind: 'source',
          categoryId: salary.id,
          label: 'Salary',
          amount: '1000',
          shareOfIncome: 100,
        },
        { id: 'hub', kind: 'hub', categoryId: null, label: 'Total', amount: '1000', shareOfIncome: 100 },
        {
          id: `expense:${food.id}`,
          kind: 'expense',
          categoryId: food.id,
          label: 'Food',
          amount: '250.1',
          shareOfIncome: 25,
        },
        { id: 'saved', kind: 'saved', categoryId: null, label: 'Saved', amount: '749.9', shareOfIncome: 75 },
      ],
      links: [
        { source: `source:${salary.id}`, target: 'hub', amount: '1000' },
        { source: 'hub', target: `expense:${food.id}`, amount: '250.1' },
        { source: 'hub', target: 'saved', amount: '749.9' },
      ],
    });
  });

  it.each([
    ['saving', '5000'],
    ['overspending', '100'],
  ])('balances and agrees with the cash flow net when %s', async (_, salaryAmount) => {
    const { id } = await createAccount(alice);
    const salary = await createCategory('Salary');
    const rent = await createCategory('Rent');
    const food = await createCategory('Food');
    await earn(id, salaryAmount, { categoryId: salary.id });
    await earn(id, '0.000000000000000001');
    await spend(id, '900', { categoryId: rent.id });
    await spend(id, '100.1', { categoryId: food.id });
    await earn(id, '0.2', { categoryId: food.id });
    await spend(id, '3');
    // Left out by `accountIds`.
    const other = await createAccount(alice, { name: 'Other' });
    await spend(other.id, '64');

    const query = `${MARCH}&accountIds=${id}`;
    const flow = await moneyFlow(query);
    const cashFlow = await alice.json<CashFlowDto>(`/api/analytics/cash-flow?${query}&granularity=month`);

    expect(sum(flow, 'source', 'deficit').toFixed()).toBe(sum(flow, 'expense', 'saved').toFixed());
    expect(new Big(flow.saved).minus(flow.deficit).toFixed()).toBe(cashFlow.body.totals.net);
  });

  it('nets a refund into its category instead of showing it as income', async () => {
    const { id } = await createAccount(alice);
    const clothes = await createCategory('Clothes');
    await spend(id, '80', { categoryId: clothes.id });
    await earn(id, '30', { categoryId: clothes.id });

    const flow = await moneyFlow();

    expect(flow).toMatchObject({ income: '0', expense: '50', deficit: '50' });
    expect(amountsById(flow)).toEqual({ deficit: '50', hub: '50', [`expense:${clothes.id}`]: '50' });
  });

  it('puts split shares of the ref amount on their own categories', async () => {
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR' });
    const food = await createCategory('Food');
    const home = await createCategory('Home');
    // 100 EUR that were 50 in the base currency, split 60/40.
    const divided = await spend(eur.id, '100', { refAmount: '50' });
    await split(divided.id, [
      { categoryId: food.id, amount: '60' },
      { categoryId: home.id, amount: '40' },
    ]);

    expect(amountsById(await moneyFlow())).toEqual({
      deficit: '50',
      hub: '50',
      [`expense:${food.id}`]: '30',
      [`expense:${home.id}`]: '20',
    });
  });

  it('leaves out everything that is not statistics', async () => {
    const wallet = await createAccount(alice);
    const bank = await createAccount(alice, { name: 'Bank' });
    const hidden = await createAccount(alice, { name: 'Hidden' });
    await exclude(hidden.id);
    const trashed = await spend(wallet.id, '1');
    expect((await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBeLessThan(300);
    await spend(wallet.id, '2', { isPlanned: true });
    const excluded = await earn(wallet.id, '4');
    const marked = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [excluded.id], excludeFromStats: true },
    });
    expect(marked.status).toBe(200);
    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: wallet.id,
        toAccountId: bank.id,
        fromAmount: '8',
        toAmount: '8',
        refAmount: '8',
        time: '2026-03-10T12:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);
    await spend(hidden.id, '16');

    expect(await moneyFlow()).toMatchObject(NOTHING);
  });

  it('answers zeros and empty lists for a range with nothing in it', async () => {
    expect(await moneyFlow()).toEqual({ from: '2026-03-01', to: '2026-03-31', currencyCode: null, ...NOTHING });
  });

  it("shows nothing of another user's figures or categories", async () => {
    const { id } = await createAccount(alice);
    const salary = await createCategory('Salary');
    await earn(id, '100', { categoryId: salary.id });

    expect(await moneyFlow(MARCH, bob)).toMatchObject(NOTHING);
    expect(await moneyFlow(`${MARCH}&accountIds=${id}`, bob)).toMatchObject(NOTHING);
  });

  it('narrows to the counted accounts in accountIds and ignores excluded and foreign ones', async () => {
    const wallet = await createAccount(alice);
    const bank = await createAccount(alice, { name: 'Bank' });
    const hidden = await createAccount(alice, { name: 'Hidden' });
    const theirs = await createAccount(bob);
    await spend(wallet.id, '1');
    await spend(bank.id, '2');
    await spend(hidden.id, '4');
    await spend(theirs.id, '8', {}, bob);
    await exclude(hidden.id);
    const expenseOf = async (...ids: string[]) => (await moneyFlow(`${MARCH}&accountIds=${ids.join(',')}`)).expense;

    expect(await expenseOf(wallet.id)).toBe('1');
    expect(await expenseOf(wallet.id, bank.id)).toBe('3');
    expect(await expenseOf(wallet.id, hidden.id, theirs.id)).toBe('1');
    expect(await expenseOf(hidden.id, theirs.id)).toBe('0');
  });

  it('makes as many D1 queries for five years as for a month', async () => {
    const { id } = await createAccount(alice);
    await spend(id, '5');
    await spend(id, '5', { time: '2022-06-01T00:00:00.000Z' });

    expect(await queriesOf('from=2021-04-01&to=2026-03-31')).toBe(await queriesOf(MARCH));
  });

  it.each([
    ['a reversed range', 'from=2026-03-02&to=2026-03-01'],
    ['more than 500 calendar years', 'from=1500-01-01&to=2000-01-01'],
    ['a missing end', 'from=2026-03-01'],
    ['a day that does not exist', 'from=2026-02-30&to=2026-03-31'],
  ])('answers 422 for %s', async (_, query) => {
    const res = await alice.json(`/api/analytics/money-flow?${query}`);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'validation_error', issues: [expect.any(Object)] });
  });

  it('takes 500 calendar years', async () => {
    expect(await moneyFlow('from=1501-01-01&to=2000-12-31')).toMatchObject(NOTHING);
  });

  it('needs a signed-in user', async () => {
    const res = await worker.fetch(
      new Request(`https://api.example.com/api/analytics/money-flow?${MARCH}`),
      env as never,
      createExecutionContext(),
    );
    expect(res.status).toBe(401);
  });
});
