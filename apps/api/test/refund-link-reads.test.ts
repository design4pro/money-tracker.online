import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RefundLinkDto, TransactionDto, TransactionPageDto, TransactionRefundLinkDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;
let wallet: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
  wallet = await createAccount('Wallet');
});

async function createAccount(name: string, currencyCode = 'USD') {
  const res = await alice.json<{ id: string }>('/api/accounts', {
    body: { name, currencyCode, initialBalance: '1000' },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

const record = async (body: Record<string, unknown>) => {
  const res = await alice.json<TransactionDto>('/api/transactions', {
    body: { accountId: wallet, refAmount: body.amount, time: '2026-03-15T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};
const purchase = (amount = '100', fields: Record<string, unknown> = {}) =>
  record({ type: 'expense', amount, ...fields });
const credit = (amount = '30', fields: Record<string, unknown> = {}) => record({ type: 'income', amount, ...fields });

const link = async (originalId: string, refundId: string, amount?: string) => {
  const res = await alice.json<RefundLinkDto>('/api/refund-links', { body: { originalId, refundId, amount } });
  expect(res.status).toBe(201);
  return res.body;
};

const linksOf = (transactionId: string, client = alice) =>
  client.json<TransactionRefundLinkDto[]>(`/api/transactions/${transactionId}/refund-links`);

describe('GET /transactions/:id/refund-links', () => {
  it('lists the links of an original, each with its refund and share', async () => {
    const bought = await purchase('100');
    const first = await credit('30', { time: '2026-03-16T12:00:00.000Z', note: 'returned shoes' });
    const second = await credit('50', { time: '2026-03-17T12:00:00.000Z' });
    const whole = await link(bought.id, first.id);
    const part = await link(bought.id, second.id, '20');

    const res = await linksOf(bought.id);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body).toEqual(
      expect.arrayContaining([
        {
          ...whole,
          share: '30',
          counterpart: {
            id: first.id,
            time: '2026-03-16T12:00:00.000Z',
            accountId: wallet,
            amount: '30',
            currencyCode: 'USD',
            note: 'returned shoes',
          },
        },
        {
          ...part,
          share: '20',
          counterpart: {
            id: second.id,
            time: '2026-03-17T12:00:00.000Z',
            accountId: wallet,
            amount: '50',
            currencyCode: 'USD',
            note: null,
          },
        },
      ]),
    );
  });

  it('lists the links of a refund, each with its original', async () => {
    const abroad = await createAccount('Abroad', 'EUR');
    const bought = await purchase('80', { accountId: abroad, refAmount: '90', time: '2026-03-01T12:00:00.000Z' });
    const back = await credit('30');
    const made = await link(bought.id, back.id);

    const res = await linksOf(back.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        ...made,
        share: '30',
        counterpart: {
          id: bought.id,
          time: '2026-03-01T12:00:00.000Z',
          accountId: abroad,
          amount: '80',
          currencyCode: 'EUR',
          note: null,
        },
      },
    ]);
  });

  it('answers [] for a transaction without links', async () => {
    expect(await linksOf((await purchase()).id)).toEqual({ status: 200, body: [] });
  });

  it("answers 404 for an unknown transaction and for another user's", async () => {
    const bought = await purchase();
    await link(bought.id, (await credit()).id);

    expect((await linksOf('nope')).status).toBe(404);
    expect((await linksOf(bought.id, bob)).status).toBe(404);
  });
});

/** `refund` of every row of the list, by transaction id. */
const listed = async (query = '') => {
  const res = await alice.json<TransactionPageDto>(`/api/transactions${query}`);
  expect(res.status).toBe(200);
  return Object.fromEntries(res.body.items.map((row) => [row.id, row.refund]));
};

/** The row as a save answers it. */
const saved = async (id: string) => {
  const res = await alice.json<TransactionDto>(`/api/transactions/${id}`, { method: 'PATCH', body: { note: 'x' } });
  expect(res.status).toBe(200);
  return res.body;
};

/** A link written past the ledger's rules, as a restored backup can hold. */
const insertLink = (originalId: string, refundId: string, amount: string | null = null, userId = alice.userId) =>
  env.DB.prepare('INSERT INTO refund_links (id, user_id, original_id, refund_id, amount) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, originalId, refundId, amount)
    .run();

describe('refund on a transaction', () => {
  it('is null without links, marks a refund, and sums what an original got back', async () => {
    const plain = await purchase('5');
    const bought = await purchase('100');
    const whole = await credit('0.1');
    const part = await credit('50');
    expect(plain.refund).toBeNull();
    await link(bought.id, whole.id);
    await link(bought.id, part.id, '0.2');

    const marks = {
      [plain.id]: null,
      [bought.id]: { role: 'refunded', refundedAmount: '0.3' },
      [whole.id]: { role: 'refund' },
      [part.id]: { role: 'refund' },
    };
    expect(await listed()).toEqual(marks);
    for (const [id, refund] of Object.entries(marks)) expect((await saved(id)).refund).toEqual(refund);
  });

  it('sums only the shares in the currency of the original', async () => {
    const abroad = await createAccount('Abroad', 'EUR');
    const bought = await purchase('100');
    const mixed = await purchase('100');
    const euros = await credit('40', { accountId: abroad, refAmount: '44' });
    await link(bought.id, euros.id, '10');
    await link(mixed.id, euros.id, '10');
    await link(mixed.id, (await credit('25')).id);

    const rows = await listed();

    expect(rows[bought.id]).toEqual({ role: 'refunded', refundedAmount: '0' });
    expect(rows[mixed.id]).toEqual({ role: 'refunded', refundedAmount: '25' });
  });

  it('reports links as stored when they break the rules, as restored ones can', async () => {
    const bought = await purchase('10');
    const back = await credit('30');
    const further = await credit('7');
    await insertLink(bought.id, back.id);
    await insertLink(back.id, further.id);

    const rows = await listed();

    expect(rows[bought.id]).toEqual({ role: 'refunded', refundedAmount: '30' });
    // On both sides of a chain, the row is marked by what it got back.
    expect(rows[back.id]).toEqual({ role: 'refunded', refundedAmount: '7' });
    expect(rows[further.id]).toEqual({ role: 'refund' });
    expect((await linksOf(back.id)).body.map((l) => l.share).sort()).toEqual(['30', '7']);
  });

  it("ignores a link stored under another user's id", async () => {
    const bought = await purchase();
    const back = await credit();
    await insertLink(bought.id, back.id, null, bob.userId);

    expect(await listed()).toEqual({ [bought.id]: null, [back.id]: null });
    expect((await linksOf(bought.id)).body).toEqual([]);
  });

  it('is on the rows of the transfer recommendations too', async () => {
    const savings = await createAccount('Savings');
    const sent = await purchase('30');
    const received = await credit('30', { accountId: savings });
    await link(await purchase('100').then((row) => row.id), received.id);

    const res = await alice.json<TransactionDto[]>(`/api/transfers/recommendations?transactionId=${sent.id}`);

    expect(res.body.map((row) => row.refund)).toEqual([{ role: 'refund' }]);
  });
});

describe('refund on a long page', () => {
  it('is on every row of a page larger than one chunk of bound parameters', async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 2, 1, 0, minute)).toISOString();
    // Newest first, so the first and the last of 120 rows fall into different chunks.
    const rows = [];
    for (let i = 0; i < 60; i++) {
      rows.push({ bought: await purchase('2', { time: at(i) }), back: await credit('1', { time: at(119 - i) }) });
    }
    for (const { bought, back } of rows) await link(bought.id, back.id);

    const marks = await listed('?limit=200');

    expect(Object.keys(marks)).toHaveLength(120);
    for (const { bought, back } of rows) {
      expect(marks[bought.id]).toEqual({ role: 'refunded', refundedAmount: '1' });
      expect(marks[back.id]).toEqual({ role: 'refund' });
    }
  }, 60_000);
});
