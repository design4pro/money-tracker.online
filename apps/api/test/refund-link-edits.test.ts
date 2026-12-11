import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { RefundLinkDto, TransactionDto, TransactionPageDto, TransferSuggestionsDto } from '@mt/shared';

import { purgeExpiredTrash } from '../src/lib/purge-trash';
import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let wallet: string;
let savings: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  wallet = await createAccount('Wallet');
  savings = await createAccount('Savings');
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
  const res = await alice.json<RefundLinkDto>('/api/refund-links', {
    body: { originalId, refundId, ...(amount !== undefined && { amount }) },
  });
  expect(res.status).toBe(201);
  return res.body;
};

const row = async (id: string) =>
  (await alice.json<TransactionPageDto>('/api/transactions?limit=200')).body.items.find((item) => item.id === id)!;

async function expectBalancesHold() {
  for (const accountId of [wallet, savings]) {
    const report = await checkInvariant(env.DB, { accountId });
    expect(report.ok, JSON.stringify(report)).toBe(true);
  }
}

async function edit(id: string, body: Record<string, unknown>) {
  const res = await alice.json<{ error?: string; message?: string }>(`/api/transactions/${id}`, {
    method: 'PATCH',
    body,
  });
  await expectBalancesHold();
  return res;
}

/** The edit answers 422 with the message and leaves the row as it was. */
async function expectEditRefused(id: string, body: Record<string, unknown>, message: RegExp) {
  const before = await row(id);
  const res = await edit(id, body);
  expect(res.status).toBe(422);
  expect(res.body).toMatchObject({ error: 'ValidationError', message: expect.stringMatching(message) });
  expect(await row(id)).toEqual(before);
}

const expectEdited = async (id: string, body: Record<string, unknown>) => {
  expect((await edit(id, body)).status).toBe(200);
};

describe('PATCH /transactions/:id on a refund-linked transaction', () => {
  it('refuses a new type on either side until the link is removed', async () => {
    const bought = await purchase();
    const back = await credit();
    const { id } = await link(bought.id, back.id);

    await expectEditRefused(bought.id, { type: 'income' }, /remove its refund links first/);
    await expectEditRefused(back.id, { type: 'expense' }, /remove its refund links first/);

    expect((await alice.request(`/api/refund-links/${id}`, { method: 'DELETE' })).status).toBe(204);
    await expectEdited(back.id, { type: 'expense' });
  });

  it('allows every other edit, the same type included', async () => {
    const bought = await purchase();
    const back = await credit();
    await link(bought.id, back.id);

    await expectEdited(bought.id, { type: 'expense', note: 'shoes', time: '2026-03-01T12:00:00.000Z' });
    await expectEdited(back.id, { type: 'income', note: 'returned', accountId: savings });
    expect(await row(bought.id)).toMatchObject({ type: 'expense', note: 'shoes', refund: { role: 'refunded' } });
    expect(await row(back.id)).toMatchObject({ accountId: savings, note: 'returned', refund: { role: 'refund' } });
  });
});

describe('PATCH /transactions/:id lowering a refund-linked amount', () => {
  it('stops a refund at the sum of its shares', async () => {
    const back = await credit('50');
    await link((await purchase()).id, back.id, '20');
    await link((await purchase()).id, back.id, '10.5');

    await expectEditRefused(back.id, { amount: '30.49' }, /refund links hold 30\.5/);
    await expectEdited(back.id, { amount: '30.5' });
    expect((await row(back.id)).amount).toBe('30.5');
  });

  it('lets a refund linked as a whole go down, as its share follows', async () => {
    const back = await credit('30');
    await link((await purchase()).id, back.id);

    await expectEdited(back.id, { amount: '5' });
    expect((await row(back.id)).amount).toBe('5');
  });

  it('stops an original at what it got back in its own currency', async () => {
    const abroad = await createAccount('Zloty', 'PLN');
    const bought = await purchase('100');
    await link(bought.id, (await credit('30')).id);
    await link(bought.id, (await credit('50')).id, '20.25');
    await link(bought.id, (await credit('400', { accountId: abroad, refAmount: '100' })).id);

    await expectEditRefused(bought.id, { amount: '50.24' }, /refund links hold 50\.25/);
    await expectEdited(bought.id, { amount: '50.25' });
    expect((await row(bought.id)).amount).toBe('50.25');
  });

  it('applies to an amount sent with a move to another account', async () => {
    const bought = await purchase('100');
    await link(bought.id, (await credit('30')).id);

    await expectEditRefused(bought.id, { accountId: savings, amount: '29' }, /refund links hold 30/);
    await expectEdited(bought.id, { accountId: savings, amount: '30' });
    expect(await row(bought.id)).toMatchObject({ accountId: savings, amount: '30' });
  });

  it.each(['original', 'refund'] as const)('keeps counting the shares while the %s is in the trash', async (side) => {
    const bought = await purchase('100');
    const back = await credit('50');
    await link(bought.id, back.id, '40');
    const [trashed, other] = side === 'original' ? [bought, back] : [back, bought];
    expect((await alice.request(`/api/transactions/${trashed.id}/trash`, { method: 'POST' })).status).toBeLessThan(300);
    await expectBalancesHold();

    await expectEditRefused(other.id, { amount: '39' }, /refund links hold 40/);

    expect((await alice.request(`/api/transactions/${trashed.id}/restore`, { method: 'POST' })).status).toBeLessThan(
      300,
    );
    await expectBalancesHold();
    expect((await row(bought.id)).refund).toEqual({ role: 'refunded', refundedAmount: '40' });
    expect((await row(back.id)).refund).toEqual({ role: 'refund' });
  });

  it('leaves other edits possible when stored links already hold more than the amount', async () => {
    // As a restored backup can: its links are not checked again.
    const bought = await purchase('10');
    const back = await credit('30');
    await env.DB.prepare(
      "INSERT INTO refund_links (id, user_id, original_id, refund_id, amount) VALUES ('over', ?, ?, ?, NULL)",
    )
      .bind(alice.userId, bought.id, back.id)
      .run();

    await expectEdited(bought.id, { note: 'shoes', amount: '10' });
    await expectEdited(bought.id, { amount: '20' });
    await expectEditRefused(bought.id, { amount: '19' }, /refund links hold 30/);
    expect((await row(bought.id)).amount).toBe('20');
  });
});

describe('PATCH /transactions/:id making an original look refunded by more than it cost', () => {
  it('stops a refund raised above its original, and lets it go down', async () => {
    const bought = await purchase('100');
    const back = await credit('80');
    await link(bought.id, back.id);

    await expectEditRefused(back.id, { amount: '150' }, /refunded by 150, more than its amount 100/);
    await expectEdited(back.id, { amount: '60' });
    await expectEdited(back.id, { amount: '100' });
    expect((await row(bought.id)).refund).toEqual({ role: 'refunded', refundedAmount: '100' });
  });

  it('counts the other refunds of the original', async () => {
    const bought = await purchase('100');
    const back = await credit('30');
    await link(bought.id, back.id);
    await link(bought.id, (await credit('50')).id);

    await expectEditRefused(back.id, { amount: '50.01' }, /refunded by 100\.01/);
    await expectEdited(back.id, { amount: '50' });
    expect((await row(bought.id)).refund).toEqual({ role: 'refunded', refundedAmount: '100' });
  });

  it('stops an original lowered under its refund', async () => {
    const bought = await purchase('100');
    await link(bought.id, (await credit('80')).id);

    await expectEditRefused(bought.id, { amount: '70' }, /refund links hold 80/);
    await expectEdited(bought.id, { amount: '80' });
    expect((await row(bought.id)).amount).toBe('80');
  });

  it('holds a partial share to its own amount, whatever its refund grows to', async () => {
    const bought = await purchase('100');
    const back = await credit('50');
    await link(bought.id, back.id, '40');

    await expectEdited(back.id, { amount: '500' });
    await expectEditRefused(back.id, { amount: '39' }, /refund links hold 40/);
    expect((await row(back.id)).amount).toBe('500');
  });

  it.each(['original', 'refund'] as const)('refuses a new currency on the %s of a link', async (side) => {
    const abroad = await createAccount('Zloty', 'PLN');
    const bought = await purchase('100');
    const back = await credit('30');
    await link(bought.id, back.id);
    const edited = side === 'original' ? bought : back;

    await expectEditRefused(edited.id, { accountId: abroad, amount: '30' }, /currency .* refund links/);
    expect((await row(edited.id)).accountId).toBe(wallet);
  });

  it('leaves rows without links alone', async () => {
    const abroad = await createAccount('Zloty', 'PLN');
    const bought = await purchase('100');
    await link(bought.id, (await credit('80')).id);
    const other = await credit('10');

    await expectEdited(other.id, { amount: '500' });
    await expectEdited(other.id, { accountId: abroad, amount: '500' });
    expect(await row(other.id)).toMatchObject({ accountId: abroad, amount: '500' });
  });
});

describe('POST /transactions/bulk-update on refund-linked transactions', () => {
  it('edits them, as it cannot change a type, an amount or a currency', async () => {
    const bought = await purchase();
    const back = await credit();
    await link(bought.id, back.id);

    const res = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [bought.id, back.id], note: 'shoes', type: 'income', amount: '1', accountId: savings },
    });

    expect(res.body).toEqual({ processed: 2, skipped: [] });
    expect(await row(bought.id)).toMatchObject({ type: 'expense', amount: '100', accountId: wallet, note: 'shoes' });
    expect(await row(back.id)).toMatchObject({ type: 'income', amount: '30', accountId: wallet, note: 'shoes' });
  });
});

describe('POST /transfers/link with a refund-linked transaction', () => {
  it.each(['expense', 'income'] as const)('answers 422 when the %s is linked, and links nothing', async (leg) => {
    const sent = await purchase('30');
    const received = await credit('30', { accountId: savings });
    const { id } =
      leg === 'expense' ? await link(sent.id, (await credit('5')).id) : await link((await purchase()).id, received.id);

    const transfer = () => alice.json('/api/transfers/link', { body: { expenseId: sent.id, incomeId: received.id } });
    const res = await transfer();

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'ValidationError', message: expect.stringMatching(/refund links/) });
    expect((await row(sent.id)).transferId).toBeNull();
    await expectBalancesHold();

    expect((await alice.request(`/api/refund-links/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await transfer()).status).toBe(200);
  });
});

describe('transfer suggestions and refund links', () => {
  const recommendations = async (id: string) =>
    (await alice.json<TransactionDto[]>(`/api/transfers/recommendations?transactionId=${id}`)).body.map((r) => r.id);
  const scanned = async () =>
    (
      await alice.json<TransferSuggestionsDto>('/api/transfers/suggestions?from=2026-03-01&to=2026-03-31')
    ).body.items.map(({ expense, matches }) => [expense.id, matches.map((m) => m.transaction.id)]);

  it('never offers a refund-linked row, on either side of its link', async () => {
    const sent = await purchase('30');
    const received = await credit('30', { accountId: savings });
    const refundedPurchase = await purchase('30');
    const refund = await credit('30', { accountId: savings });
    await link(refundedPurchase.id, refund.id);

    expect(await recommendations(sent.id)).toEqual([received.id]);
    expect(await recommendations(received.id)).toEqual([sent.id]);
    expect(await recommendations(refundedPurchase.id)).toEqual([]);
    expect(await recommendations(refund.id)).toEqual([]);
    expect(await scanned()).toEqual([[sent.id, [received.id]]]);
  });

  it('offers the rows again once the link is removed', async () => {
    const sent = await purchase('30');
    const received = await credit('30', { accountId: savings });
    const { id } = await link(sent.id, (await credit('30')).id);
    expect(await scanned()).toEqual([]);

    await alice.request(`/api/refund-links/${id}`, { method: 'DELETE' });

    expect(await recommendations(sent.id)).toEqual([received.id]);
    expect(await scanned()).toEqual([[sent.id, [received.id]]]);
  });
});

describe('a purge of the trash', () => {
  it.each(['original', 'refund'] as const)('removes the links of a purged %s', async (side) => {
    const bought = await purchase();
    const back = await credit();
    await link(bought.id, back.id);
    const gone = side === 'original' ? bought : back;
    await alice.request(`/api/transactions/${gone.id}/trash`, { method: 'POST' });

    expect(await purgeExpiredTrash({ ...env }, new Date(Date.now() + 365 * 86_400_000))).toBe(1);

    expect((await env.DB.prepare('SELECT id FROM refund_links').all()).results).toEqual([]);
    await expectBalancesHold();
  });
});
