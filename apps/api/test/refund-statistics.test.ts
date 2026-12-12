import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  BudgetDto,
  CashFlowDto,
  MoneyFlowDto,
  OverviewDto,
  PivotDto,
  RefundLinkDto,
  SpendingByCategoryDto,
  TrackerDto,
  TransactionDto,
} from '@mt/shared';
import type { FireDto } from '@mt/shared/fire';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;
let wallet: string;
let food: string;
let home: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
  await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
  wallet = await account('Wallet');
  food = await category('Food');
  home = await category('Home');
});

async function account(name: string, currencyCode = 'USD', extra: Record<string, unknown> = {}) {
  const res = await alice.json<{ id: string }>('/api/accounts', {
    body: { name, currencyCode, initialBalance: '1000', refInitialBalance: '1000', ...extra },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}
async function category(name: string) {
  const res = await alice.json<{ id: string }>('/api/categories', { body: { name, color: '#ff0000' } });
  expect(res.status).toBe(201);
  return res.body.id;
}

const record = async (body: Record<string, unknown>) => {
  const res = await alice.json<TransactionDto>('/api/transactions', {
    body: { accountId: wallet, refAmount: body.amount, time: '2026-03-10T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};
const purchase = (amount = '100', fields: Record<string, unknown> = {}) =>
  record({ type: 'expense', amount, categoryId: food, ...fields });
const credit = (amount = '30', fields: Record<string, unknown> = {}) =>
  record({ type: 'income', amount, time: '2026-03-15T12:00:00.000Z', ...fields });

const link = async (originalId: string, refundId: string, amount?: string) => {
  const res = await alice.json<RefundLinkDto>('/api/refund-links', { body: { originalId, refundId, amount } });
  expect(res.status).toBe(201);
  return res.body;
};
/** A link written past the ledger's rules, as a restored backup can hold. */
const insertLink = (originalId: string, refundId: string, amount: string | null = null) =>
  env.DB.prepare('INSERT INTO refund_links (id, user_id, original_id, refund_id, amount) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), alice.userId, originalId, refundId, amount)
    .run();
const patch = async (id: string, body: Record<string, unknown>) => {
  const res = await alice.json(`/api/transactions/${id}`, { method: 'PATCH', body });
  expect(res.status).toBe(200);
};
/** Planned after the link, as a restored backup can hold it; the edit guards refuse it through the API. */
const plan = async (id: string) => {
  await env.DB.prepare('UPDATE transactions SET is_planned = 1 WHERE id = ?').bind(id).run();
};
const trash = async (id: string) =>
  expect((await alice.request(`/api/transactions/${id}/trash`, { method: 'POST' })).status).toBeLessThan(300);
const split = async (id: string, splits: { categoryId: string; amount: string }[]) =>
  expect((await alice.json(`/api/transactions/${id}/splits`, { method: 'PUT', body: { splits } })).status).toBe(200);

const overview = async (month: string, months = 3) => {
  const res = await alice.json<OverviewDto>(`/api/analytics/overview?month=${month}&months=${months}`);
  expect(res.status).toBe(200);
  return res.body;
};
const totals = async (month: string) => {
  const { income, expense, net } = (await overview(month)).totals;
  return { income, expense, net };
};
const spending = async (month: string) => {
  const res = await alice.json<SpendingByCategoryDto>(`/api/analytics/spending-by-category?month=${month}`);
  expect(res.status).toBe(200);
  return Object.fromEntries(res.body.categories.map((row) => [row.categoryId, row.amount]));
};
const byCategory = async (month: string) =>
  Object.fromEntries((await overview(month)).byCategory.map((row) => [row.categoryId, row.amount]));

describe('statistics net linked refunds', () => {
  it('moves a whole refund off the original: March Food 70, expense 70, income 0, net -70 (AC1)', async () => {
    const bought = await purchase('100');
    const back = await credit('30');
    expect(await totals('2026-03')).toEqual({ income: '30', expense: '100', net: '-70' });
    await link(bought.id, back.id);

    expect(await totals('2026-03')).toEqual({ income: '0', expense: '70', net: '-70' });
    expect(await byCategory('2026-03')).toEqual({ [food]: '70' });
    expect(await spending('2026-03')).toEqual({ [food]: '70' });
    const monthly = await alice.json<{
      categories: { categoryId: string; series: { month: string; amount: string }[] }[];
    }>('/api/analytics/spending-by-category/monthly?month=2026-03&months=2');
    expect(monthly.body.categories.find((row) => row.categoryId === food)?.series.at(-1)?.amount).toBe('70');
  });

  it('shows the same netted figure in the budget (AC1)', async () => {
    const line = (
      await alice.json<{ id: string }>('/api/budget/lines', { body: { name: 'Food', categoryIds: [food] } })
    ).body.id;
    await alice.json(`/api/budget/lines/${line}/assignments/2026-03`, { method: 'PUT', body: { amount: '200' } });
    await link((await purchase('100')).id, (await credit('30')).id);

    const body = (await alice.json<BudgetDto>('/api/budget?month=2026-03')).body;
    expect(body.lines[0]).toMatchObject({ spent: '70', remaining: '130' });
    expect(body.totals.spent).toBe('70');
  });

  it('gives FIRE the netted figures: the refund leaves income and the spending drops (AC1)', async () => {
    const now = new Date();
    const at = (ago: number, day: number) =>
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - ago, day, 12)).toISOString();
    for (let ago = 1; ago <= 3; ago++) {
      await record({ type: 'income', amount: '3000', time: at(ago, 5) });
      await purchase('2000', { time: at(ago, 11), categoryId: null });
    }
    const fire = async () => (await alice.json<FireDto>('/api/analytics/fire')).body;
    expect(await fire()).toMatchObject({ annualSpending: '24000', monthlyContribution: '1000' });

    const bought = await purchase('2000', { time: at(1, 12), categoryId: null });
    const back = await credit('500', { time: at(1, 15) });
    await link(bought.id, back.id);
    // 8 000 spent over 3 months, less the 500 that came back: 7 500, and the refund is no income.
    expect(await fire()).toMatchObject({ annualSpending: '30000', monthlyContribution: '500' });
    const calendar = await alice.json<OverviewDto>(`/api/analytics/overview?month=${at(1, 1).slice(0, 7)}&months=1`);
    expect(calendar.body.totals).toMatchObject({ income: '3000', expense: '3500', net: '-500' });
  });

  it('counts only the share of a partly linked refund and leaves the rest as income (AC1)', async () => {
    const bought = await purchase('100');
    const back = await credit('50');
    await link(bought.id, back.id, '30');

    expect(await totals('2026-03')).toEqual({ income: '20', expense: '70', net: '-50' });
    expect(await byCategory('2026-03')).toEqual({ [food]: '70' });
  });

  it('nets by the refund date: an April refund lowers April and leaves March as it was (AC2)', async () => {
    const bought = await purchase('100');
    const back = await credit('30', { time: '2026-04-02T12:00:00.000Z' });
    await link(bought.id, back.id);

    expect(await totals('2026-03')).toEqual({ income: '0', expense: '100', net: '-100' });
    expect(await byCategory('2026-03')).toEqual({ [food]: '100' });
    // April has no spending to net against, so its category figure stays at 0 while its totals show the refund.
    expect(await totals('2026-04')).toEqual({ income: '0', expense: '-30', net: '30' });
    expect(await byCategory('2026-04')).toEqual({});
    expect(await spending('2026-04')).toEqual({ [food]: '0' });
  });

  it('spreads the netted share over the splits of the original pro rata (AC3)', async () => {
    const bought = await purchase('100', { categoryId: null });
    await split(bought.id, [
      { categoryId: food, amount: '60' },
      { categoryId: home, amount: '40' },
    ]);
    const back = await credit('30');
    await link(bought.id, back.id);

    expect(await byCategory('2026-03')).toEqual({ [food]: '42', [home]: '28' });
    expect(await totals('2026-03')).toEqual({ income: '0', expense: '70', net: '-70' });
  });

  it('allocates a base value that differs from the amount, to the cent', async () => {
    const bought = await purchase('100', { categoryId: null, refAmount: '10' });
    await split(bought.id, [
      { categoryId: food, amount: '33.33' },
      { categoryId: home, amount: '66.67' },
    ]);
    // 100 of 4 base units refunded: 1.33 (rounded) comes off Food, the remainder 2.67 off Home.
    const back = await credit('100', { refAmount: '4' });
    await link(bought.id, back.id);

    expect(await byCategory('2026-03')).toEqual({ [food]: '2', [home]: '4' });
    expect(await totals('2026-03')).toEqual({ income: '0', expense: '6', net: '-6' });
  });

  it('answers 200 when a refund share rounds to a negative last part', async () => {
    const [a, b, c, d] = [food, home, await category('Fun'), await category('Gifts')];
    const bought = await purchase('100', { categoryId: null });
    await split(bought.id, [
      { categoryId: a, amount: '32.5' },
      { categoryId: b, amount: '33.5' },
      { categoryId: c, amount: '33.5' },
      { categoryId: d, amount: '0.5' },
    ]);
    const back = await credit('1');
    await link(bought.id, back.id);

    expect(await totals('2026-03')).toEqual({ income: '0', expense: '99', net: '-99' });
    expect(await byCategory('2026-03')).toEqual({ [a]: '32.17', [b]: '33.16', [c]: '33.16', [d]: '0.51' });
    expect(await spending('2026-03')).toEqual({ [a]: '32.17', [b]: '33.16', [c]: '33.16', [d]: '0.51' });

    const line = (
      await alice.json<{ id: string }>('/api/budget/lines', { body: { name: 'All', categoryIds: [a, b, c, d] } })
    ).body.id;
    await alice.json(`/api/budget/lines/${line}/assignments/2026-03`, { method: 'PUT', body: { amount: '200' } });
    const budget = await alice.json<BudgetDto>('/api/budget?month=2026-03');
    expect(budget.status).toBe(200);
    expect(budget.body.lines[0]).toMatchObject({ spent: '99', remaining: '101' });
  });

  it('nets a refund that is itself split across categories', async () => {
    const bought = await purchase('100');
    const back = await credit('30', { categoryId: null });
    await split(back.id, [
      { categoryId: food, amount: '10' },
      { categoryId: home, amount: '20' },
    ]);
    await link(bought.id, back.id);

    expect(await totals('2026-03')).toEqual({ income: '0', expense: '70', net: '-70' });
    expect(await byCategory('2026-03')).toEqual({ [food]: '70' });
    expect(await spending('2026-03')).toEqual({ [food]: '70' });
  });

  describe('counts the refund as today when either side is not counted (AC4)', () => {
    type Side = 'original' | 'refund';
    const setups: [string, Side, (id: string) => Promise<void>, { income: string; expense: string }][] = [
      ['an original in the trash', 'original', trash, { income: '30', expense: '0' }],
      ['a refund in the trash', 'refund', trash, { income: '0', expense: '100' }],
      ['a planned original', 'original', plan, { income: '30', expense: '0' }],
      ['a planned refund', 'refund', plan, { income: '0', expense: '100' }],
      [
        'an excluded original',
        'original',
        (id) => patch(id, { excludeFromStats: true }),
        { income: '30', expense: '0' },
      ],
      ['an excluded refund', 'refund', (id) => patch(id, { excludeFromStats: true }), { income: '0', expense: '100' }],
    ];
    it.each(setups)('with %s', async (_name, side, apply, expected) => {
      const bought = await purchase('100');
      const back = await credit('30');
      await link(bought.id, back.id);
      await apply(side === 'original' ? bought.id : back.id);
      expect(await totals('2026-03')).toMatchObject(expected);
    });

    it.each<[Side, { income: string; expense: string }]>([
      ['original', { income: '30', expense: '0' }],
      ['refund', { income: '0', expense: '100' }],
    ])('with the account of the %s excluded from statistics', async (side, expected) => {
      const hidden = await account('Hidden');
      const bought = await purchase('100', side === 'original' ? { accountId: hidden } : {});
      const back = await credit('30', side === 'refund' ? { accountId: hidden } : {});
      await link(bought.id, back.id);
      const res = await alice.json(`/api/accounts/${hidden}`, { method: 'PATCH', body: { excludeFromStats: true } });
      expect(res.status).toBe(200);

      expect(await totals('2026-03')).toMatchObject(expected);
    });

    it('nets again when the row comes back', async () => {
      const bought = await purchase('100');
      const back = await credit('30');
      await link(bought.id, back.id);
      await patch(bought.id, { excludeFromStats: true });
      await patch(bought.id, { excludeFromStats: false });
      expect(await totals('2026-03')).toEqual({ income: '0', expense: '70', net: '-70' });
    });
  });

  describe('across currencies (AC5)', () => {
    it('nets a whole link by the refund base value', async () => {
      const euro = await account('Euro', 'EUR');
      const bought = await purchase('100');
      const back = await credit('40', { accountId: euro, refAmount: '44' });
      await link(bought.id, back.id);

      expect(await byCategory('2026-03')).toEqual({ [food]: '56' });
      expect(await totals('2026-03')).toEqual({ income: '0', expense: '56', net: '-56' });
    });

    it('nets a share by refund.refAmount x share / refund.amount, half-up', async () => {
      const euro = await account('Euro', 'EUR');
      const bought = await purchase('100');
      const back = await credit('40', { accountId: euro, refAmount: '44.02' });
      await link(bought.id, back.id, '10');

      // 44.02 x 10 / 40 = 11.005, rounded half-up to the 2 decimals of refAmount.
      expect(await byCategory('2026-03')).toEqual({ [food]: '88.99' });
      expect(await totals('2026-03')).toEqual({ income: '33.01', expense: '88.99', net: '-55.98' });
    });

    it('leaves the tracker figures as they were', async () => {
      const bought = await purchase('100');
      const back = await credit('30');
      const trackerId = (await alice.json<TrackerDto>('/api/trackers', { body: { name: 'Trip' } })).body.id;
      await alice.json(`/api/trackers/${trackerId}/add`, { body: { transactionIds: [bought.id, back.id] } });
      const read = async () => {
        const { expenses, income } = (await alice.json<TrackerDto>(`/api/trackers/${trackerId}`)).body;
        return { expenses, income };
      };
      const before = await read();
      await link(bought.id, back.id);

      expect(await read()).toEqual(before);
      expect(before).toEqual({ expenses: '100', income: '30' });
    });
  });

  describe('links that break the ledger rules, as a restored backup can hold', () => {
    it('never takes more off an original than it cost: the surplus of a refund counts as income', async () => {
      const bought = await purchase('100');
      const first = await credit('80', { time: '2026-03-12T12:00:00.000Z' });
      const second = await credit('80', { time: '2026-03-13T12:00:00.000Z' });
      await insertLink(bought.id, first.id);
      await insertLink(bought.id, second.id);

      expect(await byCategory('2026-03')).toEqual({});
      // 160 came back for a 100 purchase: the first refund is used up, the second only to 20 of its 80.
      expect(await totals('2026-03')).toEqual({ income: '60', expense: '0', net: '60' });
    });

    it('never takes more off a refund than it gave back', async () => {
      const bought = await purchase('100');
      const other = await purchase('100', { time: '2026-03-11T12:00:00.000Z' });
      const back = await credit('30');
      await insertLink(bought.id, back.id);
      await insertLink(other.id, back.id);

      expect(await totals('2026-03')).toEqual({ income: '0', expense: '170', net: '-170' });
    });

    it('caps a share above the refund at the refund', async () => {
      const bought = await purchase('100');
      const back = await credit('30');
      await insertLink(bought.id, back.id, '90');

      expect(await totals('2026-03')).toEqual({ income: '0', expense: '70', net: '-70' });
    });
  });

  it('reads links of rows past D1 bound-parameter limit in bulk', async () => {
    for (let i = 0; i < 60; i++) {
      const bought = await purchase('10');
      const back = await credit('4');
      await link(bought.id, back.id);
    }
    expect(await totals('2026-03')).toEqual({ income: '0', expense: '360', net: '-360' });
  }, 60_000);

  it("ignores another user's links", async () => {
    const bought = await purchase('100');
    const back = await credit('30');
    await env.DB.prepare('INSERT INTO refund_links (id, user_id, original_id, refund_id) VALUES (?, ?, ?, ?)')
      .bind(crypto.randomUUID(), bob.userId, bought.id, back.id)
      .run();

    expect(await totals('2026-03')).toEqual({ income: '30', expense: '100', net: '-70' });
  });
});

describe('the analytics reports agree with the overview', () => {
  const RANGE = 'from=2026-03-01&to=2026-03-31';

  it('cash flow, money flow and the pivot show the netted month', async () => {
    await link((await purchase('100')).id, (await credit('30')).id);

    const flow = (await alice.json<CashFlowDto>(`/api/analytics/cash-flow?${RANGE}&granularity=month`)).body;
    expect(flow.totals).toMatchObject({ income: '0', expense: '70', net: '-70' });

    const money = (await alice.json<MoneyFlowDto>(`/api/analytics/money-flow?${RANGE}`)).body;
    expect(money).toMatchObject({ income: '0', expense: '70' });

    const table = (
      await alice.json<PivotDto>(`/api/analytics/pivot?${RANGE}&granularity=month&rows=category&measure=expense`)
    ).body;
    expect(table.rows.find((row) => row.label === 'Food')?.total).toBe('70');
    const incomeTable = (
      await alice.json<PivotDto>(`/api/analytics/pivot?${RANGE}&granularity=month&rows=category&measure=income`)
    ).body;
    expect(incomeTable.rows).toEqual([]);
  });

  it('cash flow of selected accounts nets only when both sides are in the selection', async () => {
    const card = await account('Card');
    const bought = await purchase('100', { accountId: card });
    const back = await credit('30');
    await link(bought.id, back.id);

    const only = async (accountIds: string) =>
      (await alice.json<CashFlowDto>(`/api/analytics/cash-flow?${RANGE}&granularity=month&accountIds=${accountIds}`))
        .body.totals;
    expect(await only(wallet)).toMatchObject({ income: '30', expense: '0' });
    expect(await only(card)).toMatchObject({ income: '0', expense: '100' });
    expect(await only(`${wallet},${card}`)).toMatchObject({ income: '0', expense: '70' });
  });
});
