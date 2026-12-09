import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ListSummary, TrackerDto, TransactionDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
  await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) =>
  (
    await client.json<{ id: string }>('/api/accounts', {
      body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '1000', ...body },
    })
  ).body.id;
const category = async (client: Client, name: string, parentId?: string) =>
  (await client.json<{ id: string }>('/api/categories', { body: { name, color: '#ff0000', parentId } })).body.id;

/** Records a transaction; the base amount defaults to the amount. */
const record = async (client: Client, accountId: string, body: Record<string, unknown> = {}) => {
  const amount = (body.amount as string | undefined) ?? '10';
  const res = await client.json<TransactionDto>('/api/transactions', {
    body: { accountId, type: 'expense', amount, refAmount: amount, time: '2026-01-15T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body.id;
};

const create = (client: Client, body: Record<string, unknown> = {}) =>
  client.json<TrackerDto & Record<string, unknown>>('/api/trackers', { body: { name: 'Trip', ...body } });
const made = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await create(client, body);
  expect(res.status).toBe(201);
  return res.body;
};
const read = async (client: Client, id: string) => (await client.json<TrackerDto>(`/api/trackers/${id}`)).body;
const post = (client: Client, id: string, action: 'add' | 'remove', transactionIds: string[]) =>
  client.json<TrackerDto & Record<string, unknown>>(`/api/trackers/${id}/${action}`, { body: { transactionIds } });
const members = async (client: Client, trackerId: string) =>
  (await client.json<{ items: TransactionDto[] }>(`/api/transactions?trackerId=${trackerId}`)).body.items
    .map((t) => t.id)
    .sort();
const trash = (client: Client, id: string) => client.json(`/api/transactions/${id}/trash`, { method: 'POST' });
const restore = (client: Client, id: string) => client.json(`/api/transactions/${id}/restore`, { method: 'POST' });
const setSplits = (client: Client, id: string, splits: unknown[]) =>
  client.json(`/api/transactions/${id}/splits`, { method: 'PUT', body: { splits } });
const count = async (sql: string, ...binds: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...binds)
    .first<{ n: number }>())!.n;

describe('creating and reading a tracker', () => {
  it('answers 201 with the tracker, trims the name and starts empty', async () => {
    const res = await create(alice, { name: '  Trip  ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Trip',
      autoAdd: false,
      categoryIds: [],
      startDate: null,
      endDate: null,
      limit: null,
      archived: false,
      count: 0,
      expenses: '0',
      income: '0',
      spent: '0',
      usedPercent: null,
      left: null,
      over: false,
      rateMissing: false,
      baseCurrencyCode: 'USD',
    });
    expect(await read(alice, res.body.id)).toEqual(res.body);
  });

  it('lists the trackers of the user only, oldest first, and allows duplicate names', async () => {
    const a = await made(alice, { name: 'Same' });
    const b = await made(alice, { name: 'Same' });
    await made(bob, { name: 'Bob only' });
    const list = (await alice.json<TrackerDto[]>('/api/trackers')).body;
    expect(list.map((t) => t.id)).toEqual([a.id, b.id]);
  });

  it('accepts a 200-character name and refuses an empty one and a 201-character one', async () => {
    expect((await create(alice, { name: 'x'.repeat(200) })).status).toBe(201);
    expect((await create(alice, { name: ' ' })).status).toBe(422);
    expect((await create(alice, { name: 'x'.repeat(201) })).status).toBe(422);
  });

  it('refuses a start after the end and auto-add without a category', async () => {
    const start = await create(alice, { startDate: '2026-02-01', endDate: '2026-01-31' });
    expect(start.status).toBe(422);
    expect(start.body).toMatchObject({ error: 'start_after_end' });
    const noCategory = await create(alice, { autoAdd: true });
    expect(noCategory.status).toBe(422);
    expect(noCategory.body).toMatchObject({ error: 'tracker_needs_category' });
  });

  it.each(['0', '-5'])('refuses the limit %s and an unknown currency', async (amount) => {
    expect((await create(alice, { limit: { amount, currencyCode: 'USD' } })).status).toBe(422);
    expect((await create(alice, { limit: { amount: '5', currencyCode: 'ZZZ' } })).status).toBe(422);
  });

  it("refuses another user's category with 404 and stores nothing", async () => {
    const theirs = await category(bob, 'Food');
    expect((await create(alice, { autoAdd: true, categoryIds: [theirs] })).status).toBe(404);
    expect(await count('SELECT COUNT(*) AS n FROM trackers')).toBe(0);
  });
});

describe('updating and deleting a tracker', () => {
  it('patches fields, categories and the archive flag, and validates the merged tracker', async () => {
    const food = await category(alice, 'Food');
    const tracker = await made(alice, {
      autoAdd: true,
      categoryIds: [food],
      limit: { amount: '100', currencyCode: 'USD' },
    });

    const renamed = await alice.json<TrackerDto>(`/api/trackers/${tracker.id}`, {
      method: 'PATCH',
      body: { name: 'Groceries', limit: null, startDate: '2026-01-01' },
    });
    expect(renamed.body).toMatchObject({
      name: 'Groceries',
      limit: null,
      startDate: '2026-01-01',
      categoryIds: [food],
    });

    const archived = await alice.json<TrackerDto>(`/api/trackers/${tracker.id}`, {
      method: 'PATCH',
      body: { archived: true },
    });
    expect(archived.body.archived).toBe(true);
    const back = await alice.json<TrackerDto>(`/api/trackers/${tracker.id}`, {
      method: 'PATCH',
      body: { archived: false },
    });
    expect(back.body.archived).toBe(false);

    const noCategories = await alice.json(`/api/trackers/${tracker.id}`, {
      method: 'PATCH',
      body: { categoryIds: [] },
    });
    expect(noCategories.status).toBe(422);
    const badRange = await alice.json(`/api/trackers/${tracker.id}`, {
      method: 'PATCH',
      body: { endDate: '2025-12-31' },
    });
    expect(badRange.status).toBe(422);
    expect((await alice.json(`/api/trackers/${tracker.id}`, { method: 'PATCH', body: {} })).status).toBe(422);
  });

  it('deletes the tracker, its links and categories, and keeps the transactions', async () => {
    const food = await category(alice, 'Food');
    const account = await createAccount(alice);
    const tx = await record(alice, account, { categoryId: food });
    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });
    await post(alice, tracker.id, 'remove', [tx]);

    const res = await alice.request(`/api/trackers/${tracker.id}`, { method: 'DELETE' });
    expect(res.status).toBe(204);
    expect(await count('SELECT COUNT(*) AS n FROM trackers')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM tracker_categories')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM tracker_transactions')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM transactions')).toBe(1);
  });

  it("answers 404 on every route for another user's tracker, and for unknown transactions", async () => {
    const theirs = await made(bob);
    const account = await createAccount(alice);
    const tx = await record(alice, account);
    const mine = await made(alice);
    const id = theirs.id;
    expect((await alice.json(`/api/trackers/${id}`)).status).toBe(404);
    expect((await alice.json(`/api/trackers/${id}`, { method: 'PATCH', body: { name: 'x' } })).status).toBe(404);
    expect((await alice.json(`/api/trackers/${id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await post(alice, id, 'add', [tx])).status).toBe(404);
    expect((await post(alice, id, 'remove', [tx])).status).toBe(404);
    expect((await post(alice, mine.id, 'add', ['nope'])).status).toBe(404);
    const bobAccount = await createAccount(bob);
    const bobTx = await record(bob, bobAccount);
    expect((await post(alice, mine.id, 'add', [bobTx])).status).toBe(404);
    expect(await count('SELECT COUNT(*) AS n FROM tracker_transactions')).toBe(0);
    expect(await read(bob, id)).toMatchObject({ id, name: 'Trip' });
  });
});

describe('hand-picked trackers', () => {
  it('sums mixed currencies by their base amounts and lets a hand-picked income lower spent, whatever its category', async () => {
    const usd = await createAccount(alice);
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' });
    const a = await record(alice, usd, { amount: '10.10' });
    const b = await record(alice, eur, { amount: '5', refAmount: '5.05' });
    const c = await record(alice, usd, { amount: '0.1' });
    const d = await record(alice, usd, { amount: '0.2' });
    const refund = await record(alice, usd, { type: 'income', amount: '3.25' });
    const tracker = await made(alice, { limit: { amount: '20', currencyCode: 'USD' } });

    const res = await post(alice, tracker.id, 'add', [a, b, c, d, refund]);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      count: 5,
      expenses: '15.45',
      income: '3.25',
      spent: '12.2',
      usedPercent: 61,
      left: '7.8',
      over: false,
    });
    expect(await members(alice, tracker.id)).toEqual([a, b, c, d, refund].sort());
  });

  it('is idempotent on add and on remove, and the hand-picked date range does not apply', async () => {
    const account = await createAccount(alice);
    const early = await record(alice, account, { time: '2025-06-01T00:00:00.000Z', amount: '7' });
    const tracker = await made(alice, { startDate: '2026-01-01', endDate: '2026-01-31' });

    await post(alice, tracker.id, 'add', [early]);
    expect((await post(alice, tracker.id, 'add', [early])).body).toMatchObject({ count: 1, spent: '7' });
    expect(await count('SELECT COUNT(*) AS n FROM tracker_transactions')).toBe(1);

    await post(alice, tracker.id, 'remove', [early]);
    expect((await post(alice, tracker.id, 'remove', [early])).body).toMatchObject({ count: 0, spent: '0' });
    // The removal is stored as one exclusion row, however often it is repeated.
    expect(await count('SELECT COUNT(*) AS n FROM tracker_transactions WHERE excluded = 1')).toBe(1);
  });

  it('refuses a transfer leg with transfer_not_allowed and adds nothing of the request', async () => {
    const from = await createAccount(alice);
    const to = await createAccount(alice, { name: 'Savings' });
    const plain = await record(alice, from);
    const transfer = await alice.json<{ fromTransactionId: string }>('/api/transfers', {
      body: { fromAccountId: from, toAccountId: to, fromAmount: '5', toAmount: '5', time: '2026-01-15T12:00:00.000Z' },
    });
    const tracker = await made(alice);

    const res = await post(alice, tracker.id, 'add', [plain, transfer.body.fromTransactionId]);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'transfer_not_allowed' });
    expect(await count('SELECT COUNT(*) AS n FROM tracker_transactions')).toBe(0);
  });

  it('drops a trashed member from the figures and the list, and brings it back on restore', async () => {
    const account = await createAccount(alice);
    const tx = await record(alice, account, { amount: '9' });
    const tracker = await made(alice);
    await post(alice, tracker.id, 'add', [tx]);

    await trash(alice, tx);
    expect(await read(alice, tracker.id)).toMatchObject({ count: 0, spent: '0' });
    expect(await members(alice, tracker.id)).toEqual([]);

    await restore(alice, tx);
    expect(await read(alice, tracker.id)).toMatchObject({ count: 1, spent: '9' });
    expect(await members(alice, tracker.id)).toEqual([tx]);
  });

  it('removes the link of a permanently deleted transaction', async () => {
    const account = await createAccount(alice);
    const tx = await record(alice, account);
    const tracker = await made(alice);
    await post(alice, tracker.id, 'add', [tx]);
    await trash(alice, tx);
    await alice.json('/api/transactions/bulk-delete', { body: { ids: [tx] } });
    expect(await count('SELECT COUNT(*) AS n FROM tracker_transactions')).toBe(0);
  });

  it('leaves planned and excluded-from-stats members out of the figures but counts them in the list', async () => {
    const account = await createAccount(alice);
    const normal = await record(alice, account, { amount: '10' });
    const planned = await record(alice, account, { amount: '20', isPlanned: true });
    const hidden = await record(alice, account, { amount: '40', excludeFromStats: true });
    const tracker = await made(alice);

    const res = await post(alice, tracker.id, 'add', [normal, planned, hidden]);
    expect(res.body).toMatchObject({ count: 3, spent: '10' });

    await alice.json(`/api/transactions/${planned}`, { method: 'PATCH', body: { isPlanned: false } });
    expect((await read(alice, tracker.id)).spent).toBe('30');
  });

  it('leaves the rows of an account excluded from statistics out of the figures', async () => {
    const account = await createAccount(alice);
    const hiddenAccount = await createAccount(alice, { name: 'Hidden' });
    await alice.json(`/api/accounts/${hiddenAccount}`, { method: 'PATCH', body: { excludeFromStats: true } });
    const a = await record(alice, account, { amount: '10' });
    const b = await record(alice, hiddenAccount, { amount: '50' });
    const tracker = await made(alice);
    expect((await post(alice, tracker.id, 'add', [a, b])).body).toMatchObject({ count: 2, spent: '10' });
  });
});

describe('auto-add trackers', () => {
  it('adds the transactions of its categories inside the range, edges included, and open ends are unbounded', async () => {
    const food = await category(alice, 'Food');
    const fun = await category(alice, 'Fun');
    const account = await createAccount(alice);
    const startEdge = await record(alice, account, { categoryId: food, amount: '1', time: '2026-01-10T00:00:00.000Z' });
    const endEdge = await record(alice, account, { categoryId: food, amount: '2', time: '2026-01-20T23:59:59.999Z' });
    await record(alice, account, { categoryId: food, amount: '4', time: '2026-01-09T23:59:59.999Z' });
    await record(alice, account, { categoryId: food, amount: '8', time: '2026-01-21T00:00:00.000Z' });
    await record(alice, account, { categoryId: fun, amount: '16', time: '2026-01-15T00:00:00.000Z' });
    await record(alice, account, { amount: '32', time: '2026-01-15T00:00:00.000Z' });

    const ranged = await made(alice, {
      autoAdd: true,
      categoryIds: [food],
      startDate: '2026-01-10',
      endDate: '2026-01-20',
    });
    expect(ranged).toMatchObject({ count: 2, expenses: '3', spent: '3' });
    expect(await members(alice, ranged.id)).toEqual([startEdge, endEdge].sort());

    const open = await made(alice, { autoAdd: true, categoryIds: [food] });
    expect(open).toMatchObject({ count: 4, spent: '15' });
    const noStart = await made(alice, { autoAdd: true, categoryIds: [food], endDate: '2026-01-09' });
    expect(noStart).toMatchObject({ count: 1, spent: '4' });
    const noEnd = await made(alice, { autoAdd: true, categoryIds: [food], startDate: '2026-01-21' });
    expect(noEnd).toMatchObject({ count: 1, spent: '8' });
  });

  it('counts a subcategory through its parent and income in the categories as a refund', async () => {
    const food = await category(alice, 'Food');
    const groceries = await category(alice, 'Groceries', food);
    const account = await createAccount(alice);
    await record(alice, account, { categoryId: groceries, amount: '30' });
    await record(alice, account, { categoryId: food, amount: '20' });
    await record(alice, account, { categoryId: groceries, type: 'income', amount: '5' });

    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });

    expect(tracker).toMatchObject({ count: 3, expenses: '50', income: '5', spent: '45' });
    const childOnly = await made(alice, { autoAdd: true, categoryIds: [groceries] });
    expect(childOnly).toMatchObject({ count: 2, spent: '25' });
  });

  it('counts only the matching parts of a split transaction, and a hand-picked one whole, once', async () => {
    const food = await category(alice, 'Food');
    const fun = await category(alice, 'Fun');
    const account = await createAccount(alice);
    const split = await record(alice, account, { amount: '100' });
    await setSplits(alice, split, [
      { categoryId: food, amount: '30' },
      { categoryId: fun, amount: '70' },
    ]);

    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });
    expect(tracker).toMatchObject({ count: 1, spent: '30' });

    const picked = await post(alice, tracker.id, 'add', [split]);
    expect(picked.body).toMatchObject({ count: 1, spent: '100' });
    expect(await members(alice, tracker.id)).toEqual([split]);
  });

  it('does not count a split transaction through its own category when no part matches', async () => {
    const food = await category(alice, 'Food');
    const fun = await category(alice, 'Fun');
    const transport = await category(alice, 'Transport');
    const account = await createAccount(alice);
    const split = await record(alice, account, { categoryId: food, amount: '100' });
    await setSplits(alice, split, [
      { categoryId: fun, amount: '70' },
      { categoryId: transport, amount: '30' },
    ]);

    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });

    expect(tracker).toMatchObject({ count: 0, spent: '0' });
    expect(await members(alice, tracker.id)).toEqual([]);
  });

  it('keeps a removed transaction out after later matching edits, and add brings it back', async () => {
    const food = await category(alice, 'Food');
    const account = await createAccount(alice);
    const tx = await record(alice, account, { categoryId: food, amount: '6' });
    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });

    expect((await post(alice, tracker.id, 'remove', [tx])).body).toMatchObject({ count: 0, spent: '0' });
    await alice.json(`/api/transactions/${tx}`, {
      method: 'PATCH',
      body: { amount: '7', refAmount: '7', note: 'edited' },
    });
    expect(await read(alice, tracker.id)).toMatchObject({ count: 0, spent: '0' });
    expect(await members(alice, tracker.id)).toEqual([]);

    expect((await post(alice, tracker.id, 'add', [tx])).body).toMatchObject({ count: 1, spent: '7' });
  });

  it('keeps a transaction removed from a hand-picked tracker out when auto-add is switched on later', async () => {
    const food = await category(alice, 'Food');
    const account = await createAccount(alice);
    const tx = await record(alice, account, { categoryId: food, amount: '6' });
    const tracker = await made(alice, { autoAdd: false, categoryIds: [food] });
    await post(alice, tracker.id, 'add', [tx]);
    await post(alice, tracker.id, 'remove', [tx]);

    await alice.json(`/api/trackers/${tracker.id}`, { method: 'PATCH', body: { autoAdd: true } });

    expect(await read(alice, tracker.id)).toMatchObject({ count: 0, spent: '0' });
  });

  it('never auto-adds a transfer leg', async () => {
    const food = await category(alice, 'Food');
    const from = await createAccount(alice);
    const to = await createAccount(alice, { name: 'Savings' });
    const transfer = await alice.json<{ fromTransactionId: string }>('/api/transfers', {
      body: { fromAccountId: from, toAccountId: to, fromAmount: '5', toAmount: '5', time: '2026-01-15T12:00:00.000Z' },
    });
    // The API refuses a category on a transfer leg, so the row is written directly: auto-add must not rely on that.
    await env.DB.prepare('UPDATE transactions SET category_id = ? WHERE id = ?')
      .bind(food, transfer.body.fromTransactionId)
      .run();
    expect((await made(alice, { autoAdd: true, categoryIds: [food] })).count).toBe(0);
  });

  it('follows the list: count equals the listed members, the summary agrees, and trashed rows drop out and return', async () => {
    const food = await category(alice, 'Food');
    const account = await createAccount(alice);
    const a = await record(alice, account, { categoryId: food, amount: '1.1' });
    const b = await record(alice, account, { categoryId: food, amount: '2.2', type: 'income' });
    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });

    const listed = await members(alice, tracker.id);
    expect(listed).toEqual([a, b].sort());
    expect(tracker.count).toBe(listed.length);
    const summary = (await alice.json<ListSummary>(`/api/transactions/summary?trackerId=${tracker.id}`)).body;
    expect(summary).toMatchObject({ count: 2, expense: '1.1', income: '2.2' });

    await trash(alice, a);
    expect((await read(alice, tracker.id)).count).toBe(1);
    await restore(alice, a);
    expect((await read(alice, tracker.id)).count).toBe(2);
    expect((await alice.json(`/api/transactions?trackerId=${(await made(bob)).id}`)).body.items).toEqual([]);
  });

  it("another user's transactions never match", async () => {
    const food = await category(alice, 'Food');
    const bobFood = await category(bob, 'Food');
    const bobAccount = await createAccount(bob);
    await record(bob, bobAccount, { categoryId: bobFood });
    expect((await made(alice, { autoAdd: true, categoryIds: [food] })).count).toBe(0);
  });
});

describe('limits and rates', () => {
  it('shows the share, an over-limit tracker with a negative left, and a limit in another currency at the latest rate', async () => {
    const account = await createAccount(alice);
    const tx = await record(alice, account, { amount: '110' });
    const usd = await made(alice, { limit: { amount: '100', currencyCode: 'USD' } });
    await post(alice, usd.id, 'add', [tx]);
    expect(await read(alice, usd.id)).toMatchObject({ usedPercent: 110, left: '-10', over: true });

    const eur = await made(alice, { limit: { amount: '100', currencyCode: 'EUR' } });
    await post(alice, eur.id, 'add', [tx]);
    expect(await read(alice, eur.id)).toMatchObject({ usedPercent: null, left: null, rateMissing: true, spent: '110' });

    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-01', rate: '1.0875' },
    ]);
    expect(await read(alice, eur.id)).toMatchObject({
      usedPercent: 101.1,
      left: '-1.25',
      over: true,
      rateMissing: false,
      limit: { amount: '100', currencyCode: 'EUR' },
    });
  });
});

describe('deleting a category', () => {
  it('re-points trackers to the replacement and keeps their figures', async () => {
    const food = await category(alice, 'Food');
    const meals = await category(alice, 'Meals');
    const account = await createAccount(alice);
    await record(alice, account, { categoryId: food, amount: '12' });
    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });

    const res = await alice.request(`/api/categories/${food}?replaceWith=${meals}`, { method: 'DELETE' });

    expect(res.status).toBe(204);
    expect(await read(alice, tracker.id)).toMatchObject({ categoryIds: [meals], count: 1, spent: '12' });
  });

  it('keeps one row when the replacement is already a rule category', async () => {
    const food = await category(alice, 'Food');
    const meals = await category(alice, 'Meals');
    const tracker = await made(alice, { autoAdd: true, categoryIds: [food, meals] });
    await alice.request(`/api/categories/${food}?replaceWith=${meals}`, { method: 'DELETE' });
    expect((await read(alice, tracker.id)).categoryIds).toEqual([meals]);
  });

  it('lets an auto-add tracker without categories be renamed, but not switched to auto-add again', async () => {
    const food = await category(alice, 'Food');
    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });
    await alice.request(`/api/categories/${food}?replaceWith=none`, { method: 'DELETE' });

    const renamed = await alice.json(`/api/trackers/${tracker.id}`, { method: 'PATCH', body: { name: 'Renamed' } });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Renamed', autoAdd: true, categoryIds: [] });

    const inverted = await alice.json(`/api/trackers/${tracker.id}`, {
      method: 'PATCH',
      body: { startDate: '2026-02-01', endDate: '2026-01-01' },
    });
    expect(inverted.status).toBe(422);
    expect(inverted.body).toMatchObject({ error: 'start_after_end' });

    const again = await alice.json(`/api/trackers/${tracker.id}`, { method: 'PATCH', body: { autoAdd: true } });
    expect(again.status).toBe(422);
    expect(again.body).toMatchObject({ error: 'tracker_needs_category' });
    const empty = await alice.json(`/api/trackers/${tracker.id}`, { method: 'PATCH', body: { categoryIds: [] } });
    expect(empty.status).toBe(422);
  });

  it('drops the rule with none, and the tracker still loads and matches nothing', async () => {
    const food = await category(alice, 'Food');
    const account = await createAccount(alice);
    await record(alice, account, { categoryId: food });
    const tracker = await made(alice, { autoAdd: true, categoryIds: [food] });

    const res = await alice.request(`/api/categories/${food}?replaceWith=none`, { method: 'DELETE' });

    expect(res.status).toBe(204);
    expect(await read(alice, tracker.id)).toMatchObject({ categoryIds: [], count: 0, spent: '0', autoAdd: true });
  });
});
