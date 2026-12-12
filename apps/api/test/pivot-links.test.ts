import Big from 'big.js';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  PIVOT_MEASURES,
  PIVOT_ROW_DIMENSIONS,
  pivotCellFilters,
  reportSummary,
  transactionQuery,
  transactionSummaryQuery,
  type ListSummary,
  type PivotDto,
  type TransactionFilters,
  type TransactionPageDto,
} from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeSampleRates } from '../src/lib/sample-rates';
import { resetDatabase, signUp, type Client } from './helpers';

const TODAY = '2026-06-15';
const RANGE = { from: '2026-03-01', to: '2026-06-15' };
const at = (day: string) => `${day}T12:00:00.000Z`;

let alice: Client;
const ids: Record<string, string> = {};

const create = async (path: string, body: Record<string, unknown>) => {
  const res = await alice.json<{ id: string }>(path, { body });
  expect(res.status).toBe(201);
  return res.body.id;
};
const move = (type: 'income' | 'expense', amount: string, day: string, extra: Record<string, unknown> = {}) =>
  create('/api/transactions', {
    accountId: ids.wallet,
    type,
    amount,
    refAmount: amount,
    time: at(day),
    ...extra,
  });
const summary = async (filters: TransactionFilters) => {
  const res = await alice.json<ListSummary>(`/api/transactions/summary?${transactionSummaryQuery(filters)}`);
  expect(res.status).toBe(200);
  return res.body;
};
const list = async (filters: TransactionFilters) => {
  const res = await alice.json<TransactionPageDto>(`/api/transactions?${transactionQuery(filters, { limit: 200 })}`);
  expect(res.status).toBe(200);
  return res.body.items;
};

/** The sample ledger, plus one of everything a report cell has to single out. */
beforeAll(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  await storeSampleRates(getDb(env.DB), TODAY);
  const seeded = await env.LEDGER.getByName(alice.userId).seedSampleData({ today: TODAY, seed: 1 });
  if (!seeded.ok) throw new Error(seeded.error);

  const account = (name: string, extra: Record<string, unknown> = {}) =>
    create('/api/accounts', { name, currencyCode: 'USD', initialBalance: '10000', ...extra });
  ids.wallet = await account('Links wallet');
  const hidden = await account('Links hidden', { excludeFromStats: true });
  const category = (name: string, parentId?: string) =>
    create('/api/categories', { name, color: '#ff0000', ...(parentId && { parentId }) });
  ids.pets = await category('Pets');
  ids.vet = await category('Vet', ids.pets);
  ids.drugs = await category('Drugs', ids.vet);
  ids.acme = await create('/api/payees', { name: 'Acme' });
  ids.trip = await create('/api/tags', { name: 'Trip', color: '#00ff00' });
  const full = { categoryId: ids.pets, payeeId: ids.acme, tagIds: [ids.trip] };

  ids.original = await move('expense', '100', '2026-03-05', full);
  await move('expense', '40', '2026-04-05', { categoryId: ids.vet });
  await move('expense', '7', '2026-04-06', { categoryId: ids.drugs, payeeId: ids.acme });
  await move('expense', '13.35', '2026-04-07');
  // A linked refund of a March purchase, dated in April: April nets it, March does not move.
  ids.refund = await move('income', '30', '2026-04-10');
  const linked = await alice.json('/api/refund-links', {
    body: { originalId: ids.original, refundId: ids.refund },
  });
  if (linked.status !== 201) throw new Error(`refund link: ${linked.status}`);
  // A categorised refund larger than the month's spending in its category.
  ids.bigRefund = await move('income', '500', '2026-05-10', { categoryId: ids.vet });
  await move('expense', '5', '2026-05-11', { categoryId: ids.pets });
  // Never counted.
  await move('expense', '999', '2026-04-08', { ...full, excludeFromStats: true });
  await move('expense', '999', '2026-04-08', { ...full, accountId: hidden });
  await move('expense', '999', '2026-04-08', { ...full, isPlanned: true });
  await create('/api/transfers', {
    fromAccountId: ids.wallet,
    toAccountId: hidden,
    fromAmount: '999',
    toAmount: '999',
    time: at('2026-04-08'),
  });
}, 120_000);

describe('the list behind a report cell', () => {
  it.each(PIVOT_ROW_DIMENSIONS.flatMap((rows) => PIVOT_MEASURES.map((measure) => ({ rows, measure }))))(
    'adds up to every figure of the $measure by $rows pivot',
    async ({ rows, measure }) => {
      const res = await alice.json<PivotDto>(
        `/api/analytics/pivot?from=${RANGE.from}&to=${RANGE.to}&granularity=month&rows=${rows}&measure=${measure}`,
      );
      expect(res.status).toBe(200);
      const pivot = res.body;
      const shape = { rows, measure };
      const cells: { name: string; filters: TransactionFilters; figure: string }[] = [];
      for (const row of [...pivot.rows, null]) {
        const name = row?.label ?? 'Total';
        for (const column of pivot.columns) {
          cells.push({
            name: `${name} ${column.key}`,
            filters: pivotCellFilters(row, shape, { from: column.periodStart, to: column.periodEnd }),
            figure: row ? row.values[column.key]! : pivot.columnTotals[column.key]!,
          });
        }
        cells.push({
          name: `${name} total`,
          filters: pivotCellFilters(row, shape, RANGE, 'month'),
          figure: row ? row.total : pivot.grandTotal,
        });
      }

      const wrong: string[] = [];
      for (const { name, filters, figure } of cells) {
        const listed = (await summary(filters))[measure];
        if (!new Big(listed).eq(figure)) wrong.push(`${name}: the report has ${figure}, the list ${listed}`);
      }
      expect(wrong).toEqual([]);

      const labels = pivot.rows.map((row) => row.label);
      if (measure === 'expense') {
        const residual = { category: 'Uncategorized', subcategory: '(direct)', payee: 'No payee', tag: 'No tag' };
        expect(labels).toContain(residual[rows]);
      }
    },
    120_000,
  );

  it('lists the refunds an expense figure has netted, and nothing left out of statistics', async () => {
    const april = { from: '2026-04-01', to: '2026-04-30' };
    const pets = await list({ measure: 'expense', categoryId: ids.pets, ...april });
    expect(pets.map((item) => item.amount).sort()).toEqual(['30', '40', '7']);
  });
});

describe('list filters', () => {
  const april = { from: '2026-04-01', to: '2026-04-30', accountId: undefined as string | undefined };
  const amounts = async (filters: TransactionFilters) =>
    (await list({ ...april, accountId: ids.wallet, ...filters })).map((item) => item.amount).sort();

  it('counted: only what statistics count', async () => {
    expect(await amounts({})).toHaveLength(7);
    expect(await amounts({ counted: true })).toEqual(['13.35', '30', '40', '7']);
  });

  it('none: rows without a category, payee or tag', async () => {
    expect(await amounts({ counted: true, categoryId: 'none' })).toEqual(['13.35', '30']);
    expect(await amounts({ counted: true, payeeId: 'none' })).toEqual(['13.35', '30', '40']);
    expect(await amounts({ counted: true, tagId: 'none' })).toEqual(['13.35', '30', '40', '7']);
  });

  it('categoryOnly: the category without its subcategories', async () => {
    expect(await amounts({ counted: true, categoryId: ids.vet })).toEqual(['40', '7']);
    expect(await amounts({ counted: true, categoryId: ids.vet, categoryOnly: true })).toEqual(['40']);
    expect((await summary({ ...april, categoryId: ids.vet, categoryOnly: true })).expense).toBe('40');
  });

  it('takes the uncategorized part of a split under "no category"', async () => {
    const id = await move('expense', '10', '2026-02-02');
    const res = await alice.json(`/api/transactions/${id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: ids.pets, amount: '4' },
          { categoryId: null, amount: '6' },
        ],
      },
    });
    expect(res.status).toBe(200);
    const day = { from: '2026-02-02', to: '2026-02-02', accountId: ids.wallet, categoryId: 'none' };
    expect((await summary(day)).expense).toBe('6');
    expect((await summary({ ...day, measure: 'expense' })).expense).toBe('6');
  });

  it('leaves a fully categorised split out of "no category"', async () => {
    const id = await move('expense', '10', '2026-02-03');
    const res = await alice.json(`/api/transactions/${id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: ids.pets, amount: '4' },
          { categoryId: ids.vet, amount: '6' },
        ],
      },
    });
    expect(res.status).toBe(200);
    const day = { from: '2026-02-03', to: '2026-02-03', accountId: ids.wallet, categoryId: 'none' };
    expect(await list(day)).toEqual([]);
    expect(await list({ ...day, counted: true })).toEqual([]);
    expect(await list({ ...day, measure: 'expense' })).toEqual([]);
  });

  it('reads all dates under a report figure without any', async () => {
    const id = await move('expense', '3', '1969-07-20');
    const items = await list({ measure: 'expense', accountId: ids.wallet });
    expect(items.map((item) => item.id)).toContain(id);
  });

  it('sends what each listed row adds to the report figure, so any of them can be totalled', async () => {
    const filters: TransactionFilters = { measure: 'expense', netPeriod: 'month', ...RANGE };
    const items = await list({ ...filters, accountId: ids.wallet });
    const rows = items.flatMap((item) => item.reportParts!.map((part) => ({ ...part, transactionId: item.id })));
    expect(reportSummary(rows, 'expense', 'month')).toEqual(await summary({ ...filters, accountId: ids.wallet }));
    expect((await list({ accountId: ids.wallet, ...RANGE }))[0]).not.toHaveProperty('reportParts');
  });

  it('does not take another user’s ids', async () => {
    const bob = await signUp('bob@example.com');
    const res = await bob.json<TransactionPageDto>(
      `/api/transactions?${transactionQuery({ measure: 'expense', categoryId: ids.pets })}`,
    );
    expect(res.body.items).toEqual([]);
  });
});
