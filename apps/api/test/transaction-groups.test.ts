import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ListSummary, TransactionDto, TransactionGroupDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await client.json<{ id: string }>('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100', ...body },
  });
  expect(res.status).toBe(201);
  return res.body.id;
};

const record = async (client: Client, accountId: string, body: Record<string, unknown> = {}) => {
  const res = await client.json<TransactionDto>('/api/transactions', {
    body: { accountId, type: 'expense', amount: '10', refAmount: '10', time: '2026-01-10T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body.id;
};

const records = async (client: Client, accountId: string, n: number) =>
  Promise.all(
    Array.from({ length: n }, (_, i) => record(client, accountId, { amount: `${i + 1}`, refAmount: `${i + 1}` })),
  );

const create = (client: Client, transactionIds: string[], body: Record<string, unknown> = {}) =>
  client.json<TransactionGroupDto & Record<string, unknown>>('/api/transaction-groups', {
    body: { name: 'Trip', transactionIds, ...body },
  });

const made = async (client: Client, transactionIds: string[], body: Record<string, unknown> = {}) => {
  const res = await create(client, transactionIds, body);
  expect(res.status).toBe(201);
  return res.body;
};

const listed = async (client: Client) => (await client.json<TransactionGroupDto[]>('/api/transaction-groups')).body;
const members = async (client: Client, groupId: string) =>
  (await client.json<{ items: TransactionDto[] }>(`/api/transactions?groupId=${groupId}`)).body.items
    .map((t) => t.id)
    .sort();
const post = (client: Client, path: string, body: unknown) => client.json(`/api/transaction-groups${path}`, { body });
const trash = (client: Client, id: string) => client.json(`/api/transactions/${id}/trash`, { method: 'POST' });
const count = async (sql: string, ...binds: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...binds)
    .first<{ n: number }>())!.n;

describe('creating a group', () => {
  it('answers 201 with the group, its counts and the net of mixed currencies as an exact decimal string', async () => {
    const usd = await createAccount(alice);
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' });
    const a = await record(alice, usd, { amount: '10.10', refAmount: '10.10', time: '2026-01-10T12:00:00.000Z' });
    const b = await record(alice, eur, { amount: '5.05', refAmount: '5.05', time: '2026-01-12T12:00:00.000Z' });

    const res = await create(alice, [a, b], { name: '  Trip  ', note: 'Lisbon' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Trip',
      note: 'Lisbon',
      dateFrom: '2026-01-10T12:00:00.000Z',
      dateTo: '2026-01-12T12:00:00.000Z',
      summary: { count: 2, income: '0', expense: '15.15', net: '-15.15', transfers: '0' },
    });
    const summary = (await alice.json<ListSummary>(`/api/transactions/summary?groupId=${res.body.id}`)).body;
    expect(res.body.summary).toEqual(summary);
    expect(await members(alice, res.body.id)).toEqual([a, b].sort());
    const row = (await alice.json<{ items: TransactionDto[] }>('/api/transactions')).body.items.find((t) => t.id === a);
    expect(row?.groupId).toBe(res.body.id);
  });

  it('stores no note as null and counts a planned transaction', async () => {
    const acc = await createAccount(alice);
    const a = await record(alice, acc);
    const b = await record(alice, acc, { isPlanned: true, time: '2099-01-01T00:00:00.000Z' });
    const group = await made(alice, [a, b]);
    expect(group.note).toBeNull();
    expect(group.summary.count).toBe(2);
  });

  it('leaves a trashed transaction out of the count and brings it back on restore', async () => {
    const acc = await createAccount(alice);
    const [a, b, c] = await records(alice, acc, 3);
    const group = await made(alice, [a!, b!, c!]);

    await trash(alice, c!);
    expect((await listed(alice))[0]!.summary).toMatchObject({ count: 2, expense: '3' });
    expect(await members(alice, group.id)).toEqual([a!, b!].sort());

    await alice.json(`/api/transactions/${c}/restore`, { method: 'POST' });
    expect((await listed(alice))[0]!.summary).toMatchObject({ count: 3, expense: '6' });
  });

  it('adds both legs of a transfer and counts the transfer once, apart from net', async () => {
    const from = await createAccount(alice);
    const to = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const other = await record(alice, from, { amount: '4', refAmount: '4' });
    const transfer = await alice.json<{ fromTransactionId: string; toTransactionId: string }>('/api/transfers', {
      body: {
        fromAccountId: from,
        toAccountId: to,
        fromAmount: '30',
        toAmount: '30',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);

    const group = await made(alice, [other, transfer.body.fromTransactionId]);

    expect(await members(alice, group.id)).toEqual(
      [other, transfer.body.fromTransactionId, transfer.body.toTransactionId].sort(),
    );
    expect(group.summary).toMatchObject({ count: 2, expense: '4', net: '-4', transfers: '30' });
  });

  it.each([
    ['fewer than 2 transactions', (ids: string[]) => ids.slice(0, 1), 'group_too_small', 422],
    ['no transactions', () => [], 'group_too_small', 422],
    ['an unknown transaction', (ids: string[]) => [...ids, 'nope'], 'transactions_not_found', 422],
  ])('refuses %s', async (_name, pick, error, status) => {
    const acc = await createAccount(alice);
    const ids = await records(alice, acc, 2);
    const res = await create(alice, pick(ids));
    expect(res).toMatchObject({ status, body: { error } });
    expect(await listed(alice)).toEqual([]);
  });

  it("refuses another user's and a trashed transaction as not found", async () => {
    const acc = await createAccount(alice);
    const [a, b] = await records(alice, acc, 2);
    const theirs = await record(bob, await createAccount(bob));
    expect((await create(alice, [a!, theirs])).body).toMatchObject({ error: 'transactions_not_found' });
    await trash(alice, b!);
    expect((await create(alice, [a!, b!])).body).toMatchObject({ error: 'transactions_not_found' });
  });

  it('refuses more than 500 members with maxSize and count, and more than 100 ids per request', async () => {
    const acc = await createAccount(alice);
    const [first, ...rest] = await records(alice, acc, 2);
    const group = await made(alice, [first!, rest[0]!]);
    const many = Array.from({ length: 100 }, (_, i) => `x${i}`);
    expect((await create(alice, [...many, 'one-more'])).status).toBe(422);

    // 500 members is the cap: fill the group to 499 through SQL, then add 2 more.
    await env.DB.prepare(
      `INSERT INTO transactions (id, user_id, account_id, currency_code, amount, ref_amount, type, time)
       SELECT 'bulk' || value, ?, ?, 'USD', '1', '1', 'expense', 0 FROM json_each(?)`,
    )
      .bind(alice.userId, acc, JSON.stringify(Array.from({ length: 497 }, (_, i) => i)))
      .run();
    await env.DB.prepare(
      "INSERT INTO transaction_group_items (transaction_id, group_id) SELECT id, ? FROM transactions WHERE id LIKE 'bulk%'",
    )
      .bind(group.id)
      .run();
    const extra = await records(alice, acc, 2);
    expect(await post(alice, `/${group.id}/add`, { transactionIds: extra })).toMatchObject({
      status: 422,
      body: { error: 'group_too_large', maxSize: 500, count: 501 },
    });
  });

  it('refuses a transaction that is in another group, naming it', async () => {
    const acc = await createAccount(alice);
    const [a, b, c] = await records(alice, acc, 3);
    const first = await made(alice, [a!, b!], { name: 'Home' });
    const res = await create(alice, [b!, c!]);
    expect(res).toMatchObject({
      status: 409,
      body: { error: 'already_in_group', groups: [{ id: first.id, name: 'Home' }] },
    });
    expect(await listed(alice)).toHaveLength(1);
  });

  it('answers 422 for a blank or too long name and a too long note', async () => {
    const acc = await createAccount(alice);
    const ids = await records(alice, acc, 2);
    for (const body of [{ name: '   ' }, { name: 'x'.repeat(101) }, { note: 'x'.repeat(501) }]) {
      expect((await create(alice, ids, body)).status).toBe(422);
    }
  });
});

describe('reading groups', () => {
  it('lists the newest end date first and a group without live members by its creation time', async () => {
    const acc = await createAccount(alice);
    const old = await made(
      alice,
      [
        await record(alice, acc, { time: '2026-01-01T00:00:00.000Z' }),
        await record(alice, acc, { time: '2026-01-02T00:00:00.000Z' }),
      ],
      { name: 'Old' },
    );
    const recent = await made(
      alice,
      [
        await record(alice, acc, { time: '2026-03-01T00:00:00.000Z' }),
        await record(alice, acc, { time: '2026-03-05T00:00:00.000Z' }),
      ],
      { name: 'Recent' },
    );
    const emptied = await made(alice, await records(alice, acc, 2), { name: 'Emptied' });
    const emptiedIds = await members(alice, emptied.id);
    for (const id of emptiedIds) await trash(alice, id);

    const groups = await listed(alice);
    expect(groups.map((g) => g.name)).toEqual(['Emptied', 'Recent', 'Old']);
    expect(groups[0]).toMatchObject({ dateFrom: null, dateTo: null, summary: { count: 0, net: '0' } });
    expect(groups.find((g) => g.id === recent.id)).toMatchObject({
      dateFrom: '2026-03-01T00:00:00.000Z',
      dateTo: '2026-03-05T00:00:00.000Z',
    });
    expect(old.id).toBeTruthy();
  });

  it("answers 404 for another user's group and never lists it", async () => {
    const group = await made(alice, await records(alice, await createAccount(alice), 2));
    expect((await bob.json(`/api/transaction-groups/${group.id}`)).status).toBe(404);
    expect(await listed(bob)).toEqual([]);
    expect((await alice.json(`/api/transaction-groups/${group.id}`)).body.id).toBe(group.id);
    expect(
      (await bob.json(`/api/transaction-groups/${group.id}`, { method: 'PATCH', body: { name: 'x' } })).status,
    ).toBe(404);
    expect((await bob.json(`/api/transaction-groups/${group.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await post(bob, `/${group.id}/add`, { transactionIds: ['x'] })).status).toBe(404);
    expect((await post(bob, `/${group.id}/remove`, { transactionIds: ['x'] })).status).toBe(404);
  });

  it("treats another user's ids as not found", async () => {
    const group = await made(alice, await records(alice, await createAccount(alice), 2));
    const theirs = await record(bob, await createAccount(bob));
    expect(await post(alice, `/${group.id}/add`, { transactionIds: [theirs] })).toMatchObject({
      status: 422,
      body: { error: 'transactions_not_found' },
    });
  });
});

describe('changing a group', () => {
  it('renames it, changes and clears the note, and refuses an empty patch', async () => {
    const group = await made(alice, await records(alice, await createAccount(alice), 2), { note: 'a' });
    const path = `/api/transaction-groups/${group.id}`;
    expect((await alice.json(path, { method: 'PATCH', body: { name: ' Renovation ' } })).body).toMatchObject({
      name: 'Renovation',
      note: 'a',
    });
    expect((await alice.json(path, { method: 'PATCH', body: { note: null } })).body).toMatchObject({ note: null });
    expect((await alice.json(path, { method: 'PATCH', body: {} })).status).toBe(422);
    expect((await alice.json(path, { method: 'PATCH', body: { name: '' } })).status).toBe(422);
  });

  it('adds transactions, and adding one already in the group is a no-op', async () => {
    const acc = await createAccount(alice);
    const [a, b, c] = await records(alice, acc, 3);
    const group = await made(alice, [a!, b!]);

    const res = await post(alice, `/${group.id}/add`, { transactionIds: [b!, c!] });
    expect(res.status).toBe(200);
    expect(res.body.summary.count).toBe(3);
    const again = await post(alice, `/${group.id}/add`, { transactionIds: [c!] });
    expect(again.body.summary.count).toBe(3);
    expect(await count('SELECT COUNT(*) AS n FROM transaction_group_items')).toBe(3);
  });

  it('refuses to add a transaction of another group, naming it', async () => {
    const acc = await createAccount(alice);
    const [a, b, c, d] = await records(alice, acc, 4);
    const group = await made(alice, [a!, b!], { name: 'One' });
    const other = await made(alice, [c!, d!], { name: 'Two' });
    expect(await post(alice, `/${group.id}/add`, { transactionIds: [c!] })).toMatchObject({
      status: 409,
      body: { error: 'already_in_group', groups: [{ id: other.id, name: 'Two' }] },
    });
  });

  it('removes members while 2 or more live ones remain', async () => {
    const acc = await createAccount(alice);
    const [a, b, c] = await records(alice, acc, 3);
    const group = await made(alice, [a!, b!, c!]);
    const res = await post(alice, `/${group.id}/remove`, { transactionIds: [c!] });
    expect(res).toMatchObject({ status: 200, body: { id: group.id, summary: { count: 2 } } });
    expect(await members(alice, group.id)).toEqual([a!, b!].sort());
  });

  it('refuses a removal that leaves fewer than 2 live members, and with force deletes the group but not its transactions', async () => {
    const acc = await createAccount(alice);
    const [a, b, c] = await records(alice, acc, 3);
    const group = await made(alice, [a!, b!, c!]);
    await trash(alice, c!);

    expect(await post(alice, `/${group.id}/remove`, { transactionIds: [b!] })).toMatchObject({
      status: 409,
      body: { error: 'group_would_dissolve', remaining: 1 },
    });
    expect(await members(alice, group.id)).toEqual([a!, b!].sort());

    expect(await post(alice, `/${group.id}/remove`, { transactionIds: [b!], force: true })).toMatchObject({
      status: 200,
      body: { dissolved: true },
    });
    expect(await listed(alice)).toEqual([]);
    expect(await count('SELECT COUNT(*) AS n FROM transaction_group_items')).toBe(0);
    const left = (await alice.json<{ items: TransactionDto[] }>('/api/transactions')).body.items;
    expect(left.map((t) => t.id).sort()).toEqual([a!, b!].sort());
  });

  it('never leaves one member when two removals race', async () => {
    const acc = await createAccount(alice);
    const [a, b, c, d] = await records(alice, acc, 4);
    const group = await made(alice, [a!, b!, c!, d!]);
    const results = await Promise.all([
      post(alice, `/${group.id}/remove`, { transactionIds: [a!, b!] }),
      post(alice, `/${group.id}/remove`, { transactionIds: [c!] }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body).toMatchObject({ error: 'group_would_dissolve' });
    expect(
      await count('SELECT COUNT(*) AS n FROM transaction_group_items WHERE group_id = ?', group.id),
    ).toBeGreaterThanOrEqual(2);
  });

  it('refuses ids that are not in the group', async () => {
    const acc = await createAccount(alice);
    const [a, b, c] = await records(alice, acc, 3);
    const group = await made(alice, [a!, b!]);
    expect(await post(alice, `/${group.id}/remove`, { transactionIds: [c!] })).toMatchObject({
      status: 422,
      body: { error: 'not_in_group' },
    });
  });

  it('removes both legs of a transfer together', async () => {
    const from = await createAccount(alice);
    const to = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const [a, b] = await records(alice, from, 2);
    const t = (
      await alice.json<{ fromTransactionId: string; toTransactionId: string }>('/api/transfers', {
        body: {
          fromAccountId: from,
          toAccountId: to,
          fromAmount: '5',
          toAmount: '5',
          time: '2026-01-10T12:00:00.000Z',
        },
      })
    ).body;
    const group = await made(alice, [a!, b!, t.fromTransactionId]);
    const res = await post(alice, `/${group.id}/remove`, { transactionIds: [t.toTransactionId] });
    expect(res.status).toBe(200);
    expect(await members(alice, group.id)).toEqual([a!, b!].sort());
  });

  it('deletes a group and keeps every transaction and balance', async () => {
    const acc = await createAccount(alice);
    const ids = await records(alice, acc, 2);
    const group = await made(alice, ids);
    const balance = async () =>
      (await alice.json<{ currentBalance: string }[]>('/api/accounts')).body[0]!.currentBalance;
    const before = await balance();

    expect((await alice.json(`/api/transaction-groups/${group.id}`, { method: 'DELETE' })).status).toBe(204);

    expect(await listed(alice)).toEqual([]);
    expect(await balance()).toBe(before);
    expect(await count('SELECT COUNT(*) AS n FROM transactions WHERE user_id = ?', alice.userId)).toBe(2);
    expect((await alice.json(`/api/transaction-groups/${group.id}`, { method: 'DELETE' })).status).toBe(404);
  });
});

describe('permanent deletes and account data', () => {
  it('dissolves a group through the trash delete route', async () => {
    const acc = await createAccount(alice);
    const [a, b] = await records(alice, acc, 2);
    await made(alice, [a!, b!]);
    await trash(alice, a!);
    await alice.json('/api/transactions/bulk-delete', { body: { ids: [a!] } });
    expect(await listed(alice)).toEqual([]);
  });

  it('exports and restores a group with its items', async () => {
    const acc = await createAccount(alice);
    const [a, b] = await records(alice, acc, 2);
    const group = await made(alice, [a!, b!], { name: 'Trip', note: 'n' });
    const backup = (await (await alice.request('/api/export/backup.json')).json()) as any;
    expect(backup.data.transactionGroups).toHaveLength(1);
    expect(backup.data.transactionGroupItems.map((i: any) => i.transactionId).sort()).toEqual([a!, b!].sort());
    expect(((await (await bob.request('/api/export/backup.json')).json()) as any).data.transactionGroups).toEqual([]);

    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    expect(await count('SELECT COUNT(*) AS n FROM transaction_groups')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM transaction_group_items')).toBe(0);

    const again = await signUp('alice@example.com');
    expect((await again.json('/api/import/backup', { body: backup })).status).toBe(201);
    const [restored] = await listed(again);
    expect(restored).toMatchObject({ id: group.id, name: 'Trip', note: 'n', summary: { count: 2 } });
    expect(await members(again, group.id)).toEqual([a!, b!].sort());
  });

  it('restores a backup from before groups existed, with no group', async () => {
    const acc = await createAccount(alice);
    await made(alice, await records(alice, acc, 2));
    const backup = (await (await alice.request('/api/export/backup.json')).json()) as any;
    delete backup.data.transactionGroups;
    delete backup.data.transactionGroupItems;
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });

    const again = await signUp('alice@example.com');
    expect((await again.json('/api/import/backup', { body: backup })).status).toBe(201);
    expect(await listed(again)).toEqual([]);
    expect((await again.json<TransactionDto[]>('/api/accounts')).body).toHaveLength(1);
  });
});
