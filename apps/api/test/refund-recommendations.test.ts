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
  const amount = body.amount ?? '100';
  const res = await client.json<TransactionDto>('/api/transactions', {
    body: { accountId: wallet, amount, refAmount: amount, time: '2025-09-15T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};

const purchase = (fields: Record<string, unknown> = {}) => record(alice, { type: 'expense', ...fields });
const credit = (fields: Record<string, unknown> = {}) => record(alice, { type: 'income', ...fields });

type Role = 'refund' | 'original';

const recommend = (client: Client, transactionId: string, role: Role) =>
  client.json<TransactionDto[]>(`/api/refund-links/recommendations?transactionId=${transactionId}&role=${role}`);

const recommendedIds = async (transactionId: string, role: Role) => {
  const res = await recommend(alice, transactionId, role);
  expect(res.status).toBe(200);
  return res.body.map((row) => row.id);
};

describe('GET /refund-links/recommendations', () => {
  it('answers the purchase a refund could give back, as the transaction list shows it', async () => {
    const tag = await alice.json<{ id: string }>('/api/tags', { body: { name: 'Shop', color: '#112233' } });
    expect(tag.status).toBe(201);
    const bought = await purchase({ note: 'shoes', tagIds: [tag.body.id] });
    const back = await credit();
    const listed = (await alice.json<TransactionPageDto>('/api/transactions')).body.items;

    const res = await recommend(alice, back.id, 'refund');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([listed.find((row) => row.id === bought.id)]);
    expect(res.body[0]?.tagIds).toEqual([tag.body.id]);
  });

  /** Role `refund` asks for the purchases a credit could give back; role `original` for the credits that could. */
  const sides = {
    refund: { source: credit, candidate: purchase, sameType: credit, inside: '2025-06-15', outside: '2025-10-15' },
    original: { source: purchase, candidate: credit, sameType: purchase, inside: '2025-12-15', outside: '2025-06-15' },
  };

  it.each(['refund', 'original'] as const)('leaves out every row that cannot be linked, role %s', async (role) => {
    const { source, candidate, sameType, inside, outside } = sides[role];
    const from = await source();
    const match = await candidate();
    const alsoMatch = await candidate({ time: `${inside}T12:00:00.000Z` });

    await sameType();
    await candidate({ isPlanned: true });
    const trashed = await candidate();
    expect((await alice.request(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBe(204);
    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: wallet,
        toAccountId: savings,
        fromAmount: '100',
        toAmount: '100',
        refAmount: '100',
        time: '2025-09-15T12:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);
    await candidate({ amount: '49.99' });
    await candidate({ amount: '150.01' });
    await candidate({ time: `${outside}T12:00:00.000Z` });

    // Equally close in amount, so the newer of the two comes first.
    const newestFirst = role === 'refund' ? [match, alsoMatch] : [alsoMatch, match];
    expect(await recommendedIds(from.id, role)).toEqual(newestFirst.map((row) => row.id));
  });

  it('takes a base amount exactly 50 off', async () => {
    const back = await credit();
    const less = await purchase({ amount: '50' });
    const more = await purchase({ amount: '150', time: '2025-09-14T12:00:00.000Z' });

    expect(await recommendedIds(back.id, 'refund')).toEqual([less.id, more.id]);
  });

  it('looks 6 months back for originals, in whole days', async () => {
    const back = await credit();
    await purchase({ time: '2025-03-14T23:59:59.999Z' });
    const first = await purchase({ time: '2025-03-15T00:00:00.000Z' });
    const sameDay = await purchase({ time: '2025-09-15T23:59:59.999Z' });
    await purchase({ time: '2025-09-16T00:00:00.000Z' });

    expect(await recommendedIds(back.id, 'refund')).toEqual([sameDay.id, first.id]);
  });

  it('looks 6 months ahead for refunds, in whole days', async () => {
    const bought = await purchase();
    await credit({ time: '2025-09-14T23:59:59.999Z' });
    const sameDay = await credit({ time: '2025-09-15T00:00:00.000Z' });
    const last = await credit({ time: '2026-03-15T23:59:59.999Z' });
    await credit({ time: '2026-03-16T00:00:00.000Z' });

    expect(await recommendedIds(bought.id, 'original')).toEqual([last.id, sameDay.id]);
  });

  it('ends the 6 months on the last day of a month that is too short', async () => {
    const back = await credit({ time: '2025-08-31T12:00:00.000Z' });
    await purchase({ time: '2025-02-27T12:00:00.000Z' });
    const first = await purchase({ time: '2025-02-28T00:00:00.000Z' });

    expect(await recommendedIds(back.id, 'refund')).toEqual([first.id]);
  });

  it('answers at most 5, the closest base amount first, then the newest', async () => {
    const back = await credit();
    await purchase({ amount: '110' });
    const exactOlder = await purchase({ time: '2025-08-01T12:00:00.000Z' });
    const exact = await purchase();
    const halfOff = await purchase({ amount: '99.5' });
    const twoOff = await purchase({ amount: '102' });
    const nineOff = await purchase({ amount: '91' });
    await purchase({ amount: '111' });

    expect(await recommendedIds(back.id, 'refund')).toEqual(
      [exact, exactOlder, halfOff, twoOff, nineOff].map((row) => row.id),
    );
  });

  it('compares the amounts in the base currency', async () => {
    const euros = await createAccount(alice, 'Euros', 'EUR');
    const back = await credit();
    const abroad = await purchase({ accountId: euros, amount: '90', refAmount: '101' });
    await purchase({ accountId: euros, amount: '100', refAmount: '160' });

    expect(await recommendedIds(back.id, 'refund')).toEqual([abroad.id]);
  });

  const link = async (original: TransactionDto, refund: TransactionDto, amount?: string) => {
    const res = await alice.json('/api/refund-links', {
      body: { originalId: original.id, refundId: refund.id, amount },
    });
    expect(res.status).toBe(201);
  };

  /** A transaction too far in amount to be a candidate itself, for the other side of a link. */
  const farPurchase = () => purchase({ amount: '500' });
  const farCredit = () => credit({ amount: '500' });

  it('leaves out refunds and rows already linked to this one when looking for originals', async () => {
    const back = await credit();
    const open = await purchase();
    const partlyRefunded = await purchase({ amount: '101' });
    await link(partlyRefunded, await farCredit(), '20');

    const itselfARefund = await purchase();
    await link(await farCredit(), itselfARefund);
    const linkedToThis = await purchase();
    await link(linkedToThis, back, '10');
    const refundedInFull = await purchase();
    await link(refundedInFull, await farCredit(), '100');

    expect(await recommendedIds(back.id, 'refund')).toEqual([open.id, partlyRefunded.id]);
  });

  it('leaves out refunded, used up and already linked rows when looking for refunds', async () => {
    const bought = await purchase();
    const open = await credit();
    const partlyUsed = await credit({ amount: '101' });
    await link(await farPurchase(), partlyUsed, '20');

    const refunded = await credit();
    await link(refunded, await farPurchase(), '20');
    const wholeLinked = await credit();
    const elsewhere = await farPurchase();
    await link(elsewhere, wholeLinked);
    // The link holds while its other side is in the trash.
    expect((await alice.request(`/api/transactions/${elsewhere.id}/trash`, { method: 'POST' })).status).toBe(204);
    const usedUp = await credit();
    await link(await farPurchase(), usedUp, '60');
    await link(await farPurchase(), usedUp, '40');
    const linkedToThis = await credit();
    await link(bought, linkedToThis, '10');

    expect(await recommendedIds(bought.id, 'original')).toEqual([open.id, partlyUsed.id]);
  });

  it('offers a row that only part of the refund fits', async () => {
    const bought = await purchase();
    await link(bought, await credit({ amount: '70', time: '2025-01-01T12:00:00.000Z' }));
    const bigger = await credit();

    expect(await recommendedIds(bought.id, 'original')).toEqual([bigger.id]);
    await link(bought, bigger, '30');
  });

  it('answers nothing for a transaction that cannot take another link', async () => {
    const back = await credit();
    await link(await farPurchase(), back);
    const planned = await credit({ isPlanned: true });
    await purchase();

    expect(await recommendedIds(back.id, 'refund')).toEqual([]);
    expect(await recommendedIds(planned.id, 'refund')).toEqual([]);
  });

  it("answers [] for an unknown transaction or another user's, and never offers another user's rows", async () => {
    const back = await credit();
    await record(bob, { accountId: await createAccount(bob, 'Bob'), type: 'expense' });

    expect(await recommend(alice, 'missing', 'refund')).toEqual({ status: 200, body: [] });
    expect(await recommend(bob, back.id, 'refund')).toEqual({ status: 200, body: [] });
    expect(await recommendedIds(back.id, 'refund')).toEqual([]);
  });

  it.each(['', 'transactionId=x', 'role=refund', 'transactionId=x&role=other'])(
    'answers 422 for the query "%s"',
    async (query) => {
      expect((await alice.request(`/api/refund-links/recommendations?${query}`)).status).toBe(422);
    },
  );
});
