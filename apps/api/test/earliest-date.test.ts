import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { beforeEach, describe, expect, it } from 'vitest';

import { schema } from '@mt/db';
import type { EarliestDateDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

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
const post = async (client: Client, accountId: string, time: string, extra: Record<string, unknown> = {}) => {
  const res = await client.json('/api/transactions', {
    body: { accountId, type: 'expense', amount: '1', refAmount: '1', time, ...extra },
  });
  expect(res.status).toBe(201);
  return res.body as { id: string };
};
const earliest = async (client: Client) => {
  const res = await client.json<EarliestDateDto>('/api/analytics/earliest-date');
  expect(res.status).toBe(200);
  return res.body;
};
const today = () => new Date().toISOString().slice(0, 10);
/** The API stamps an account with the current time, so an older one is written straight to the database. */
const createdOn = (accountId: string, time: string) =>
  drizzle(env.DB)
    .update(schema.accounts)
    .set({ createdAt: new Date(time) })
    .where(eq(schema.accounts.id, accountId));
const exclude = async (client: Client, accountId: string) => {
  const res = await client.json(`/api/accounts/${accountId}`, { method: 'PATCH', body: { excludeFromStats: true } });
  expect(res.status).toBe(200);
};

describe('GET /analytics/earliest-date', () => {
  it('is null for a user with no statistics', async () => {
    expect(await earliest(alice)).toEqual({ date: null });
  });

  it('is the creation day of the first account while no transaction is older', async () => {
    const account = await createAccount(alice);
    expect(await earliest(alice)).toEqual({ date: today() });
    await post(alice, account.id, new Date(Date.now() + 40 * 86_400_000).toISOString());
    expect(await earliest(alice)).toEqual({ date: today() });
  });

  it('is the UTC day of the earliest transaction when that is before every account was created', async () => {
    const account = await createAccount(alice);
    await post(alice, account.id, '2024-05-20T12:00:00.000Z');
    await post(alice, account.id, '2024-03-07T23:59:59.000Z');
    expect(await earliest(alice)).toEqual({ date: '2024-03-07' });
  });

  it('is the creation day of an account when that is before every transaction', async () => {
    const account = await createAccount(alice);
    await post(alice, account.id, '2024-03-07T12:00:00.000Z');
    const older = await createAccount(alice, { name: 'Savings' });
    await createdOn(older.id, '2023-11-30T23:00:00.000Z');
    expect(await earliest(alice)).toEqual({ date: '2023-11-30' });
  });

  it("does not move with another user's accounts and transactions", async () => {
    const theirs = await createAccount(bob);
    await createdOn(theirs.id, '2019-01-01T12:00:00.000Z');
    await post(bob, theirs.id, '2018-01-01T12:00:00.000Z');
    expect(await earliest(alice)).toEqual({ date: null });

    const account = await createAccount(alice);
    await post(alice, account.id, '2024-03-07T12:00:00.000Z');
    expect(await earliest(alice)).toEqual({ date: '2024-03-07' });
  });

  it('does not move with an account excluded from statistics or its transactions', async () => {
    const hidden = await createAccount(alice, { name: 'Hidden' });
    await createdOn(hidden.id, '2019-01-01T12:00:00.000Z');
    await post(alice, hidden.id, '2018-01-01T12:00:00.000Z');
    await exclude(alice, hidden.id);
    expect(await earliest(alice)).toEqual({ date: null });

    await createAccount(alice);
    expect(await earliest(alice)).toEqual({ date: today() });
  });

  it('does not move with planned, trashed, transfer or excluded transactions', async () => {
    const account = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings' });
    await post(alice, account.id, '2024-03-07T12:00:00.000Z');

    await post(alice, account.id, '2020-01-01T12:00:00.000Z', { isPlanned: true });

    const trashed = await post(alice, account.id, '2020-01-02T12:00:00.000Z');
    expect((await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBeLessThan(300);

    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: account.id,
        toAccountId: savings.id,
        fromAmount: '1',
        toAmount: '1',
        refAmount: '1',
        time: '2020-01-03T12:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);

    const excluded = await post(alice, account.id, '2020-01-04T12:00:00.000Z');
    const marked = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [excluded.id], excludeFromStats: true },
    });
    expect(marked.status).toBe(200);

    expect(await earliest(alice)).toEqual({ date: '2024-03-07' });
  });
});
