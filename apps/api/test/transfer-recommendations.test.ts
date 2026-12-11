import { beforeEach, describe, expect, it } from 'vitest';

import type { TransactionDto, TransactionPageDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;
let wallet: string;
let savings: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
  wallet = await createAccount(alice, 'Wallet');
  savings = await createAccount(alice, 'Savings');
});

async function createAccount(client: Client, name: string, currencyCode = 'USD') {
  const res = await client.json<{ id: string }>('/api/accounts', {
    body: { name, currencyCode, initialBalance: '1000' },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

const record = async (client: Client, body: Record<string, unknown>) => {
  const res = await client.json<TransactionDto>('/api/transactions', {
    body: { type: 'income', amount: '100', refAmount: '100', time: '2026-03-15T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};

/** The expense on the wallet that the tests look for the other leg of. */
const sentFromWallet = () => record(alice, { accountId: wallet, type: 'expense' });

const recommend = (client: Client, transactionId: string) =>
  client.json<TransactionDto[]>(`/api/transfers/recommendations?transactionId=${transactionId}`);

const recommendedIds = async (transactionId: string) => {
  const res = await recommend(alice, transactionId);
  expect(res.status).toBe(200);
  return res.body.map((row) => row.id);
};

describe('GET /transfers/recommendations', () => {
  it('answers the other leg as the transaction list shows it', async () => {
    const tag = await alice.json<{ id: string }>('/api/tags', { body: { name: 'Moved', color: '#112233' } });
    expect(tag.status).toBe(201);
    const sent = await sentFromWallet();
    const received = await record(alice, { accountId: savings, note: 'from wallet', tagIds: [tag.body.id] });
    const listed = (await alice.json<TransactionPageDto>('/api/transactions')).body.items;

    const res = await recommend(alice, sent.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([listed.find((row) => row.id === received.id)]);
    expect(res.body[0]?.tagIds).toEqual([tag.body.id]);
  });

  it('answers expenses for an income', async () => {
    const sent = await sentFromWallet();
    const received = await record(alice, { accountId: savings });

    expect(await recommendedIds(received.id)).toEqual([sent.id]);
  });

  it('leaves out every row that could not be the other leg', async () => {
    const sent = await sentFromWallet();
    const match = await record(alice, { accountId: savings });

    await record(alice, { accountId: savings, type: 'expense' });
    await record(alice, { accountId: wallet });
    await record(alice, { accountId: savings, isPlanned: true });
    const trashed = await record(alice, { accountId: savings });
    expect((await alice.request(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBe(204);
    const split = await record(alice, { accountId: savings });
    const splitRes = await alice.json(`/api/transactions/${split.id}/splits`, {
      method: 'PUT',
      body: { splits: [{ amount: '60' }, { amount: '40' }] },
    });
    expect(splitRes.status).toBe(200);
    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: wallet,
        toAccountId: savings,
        fromAmount: '100',
        toAmount: '100',
        refAmount: '100',
        time: '2026-03-15T12:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);
    await record(alice, { accountId: savings, refAmount: '89.99' });
    await record(alice, { accountId: savings, refAmount: '110.01' });
    await record(alice, { accountId: savings, time: '2026-02-28T23:59:59.999Z' });
    await record(alice, { accountId: savings, time: '2026-03-30T00:00:00.000Z' });

    expect(await recommendedIds(sent.id)).toEqual([match.id]);
  });

  it('takes a base amount exactly 10% off and a date exactly 14 days away', async () => {
    const sent = await sentFromWallet();
    const less = await record(alice, { accountId: savings, refAmount: '90' });
    const more = await record(alice, { accountId: savings, refAmount: '110', time: '2026-03-15T13:00:00.000Z' });
    // The days are whole, whatever the time of day.
    const earlier = await record(alice, { accountId: savings, time: '2026-03-01T00:00:00.000Z' });
    const later = await record(alice, { accountId: savings, time: '2026-03-29T23:59:59.999Z' });

    expect(await recommendedIds(sent.id)).toEqual([later.id, earlier.id, less.id, more.id]);
  });

  it('answers at most 7, the same currency first, then the closest base amount, then the closest date', async () => {
    const euros = await createAccount(alice, 'Euros', 'EUR');
    const sent = await sentFromWallet();
    const add = (body: Record<string, unknown>) => record(alice, { accountId: savings, ...body });
    const otherCurrency = await add({ accountId: euros });
    const fiveOff = await add({ refAmount: '105' });
    const exactLater = await add({ time: '2026-03-20T12:00:00.000Z' });
    const exact = await add({});
    const oneOff = await add({ refAmount: '99' });
    const twoOff = await add({ refAmount: '102' });
    const threeOff = await add({ refAmount: '97' });
    const fourOff = await add({ refAmount: '104' });
    await add({ refAmount: '106' });

    expect(await recommendedIds(sent.id)).toEqual(
      [exact, exactLater, oneOff, twoOff, threeOff, fourOff, fiveOff].map((row) => row.id),
    );
    expect(otherCurrency.currencyCode).toBe('EUR');
  });

  it('answers nothing for a transaction that cannot be a leg', async () => {
    const planned = await record(alice, { accountId: wallet, type: 'expense', isPlanned: true });
    await record(alice, { accountId: savings });

    expect(await recommendedIds(planned.id)).toEqual([]);
  });

  it("answers [] for an unknown transaction or another user's, and never offers another user's rows", async () => {
    const sent = await sentFromWallet();
    await record(bob, { accountId: await createAccount(bob, 'Bob') });

    expect(await recommend(alice, 'missing')).toEqual({ status: 200, body: [] });
    expect(await recommend(bob, sent.id)).toEqual({ status: 200, body: [] });
    expect(await recommendedIds(sent.id)).toEqual([]);
  });

  it('offers a row that POST /transfers/link accepts', async () => {
    const sent = await sentFromWallet();
    await record(alice, { accountId: savings, refAmount: '95' });
    const [top] = (await recommend(alice, sent.id)).body;

    const res = await alice.json('/api/transfers/link', { body: { expenseId: sent.id, incomeId: top!.id } });

    // The endpoint answers the transfer with 200.
    expect(res.status).toBe(200);
    expect(await recommendedIds(sent.id)).toEqual([]);
  });
});
