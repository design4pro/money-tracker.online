import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { RefundLinkDto, TransactionDto } from '@mt/shared';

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
    body: { accountId: wallet, refAmount: body.amount, time: '2026-03-15T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};

const purchase = (amount = '100', fields: Record<string, unknown> = {}) =>
  record(alice, { type: 'expense', amount, ...fields });
const credit = (amount = '30', fields: Record<string, unknown> = {}) =>
  record(alice, { type: 'income', amount, ...fields });

/** The stored links; no route lists them. */
const stored = async () =>
  (
    await env.DB.prepare(
      'SELECT original_id AS originalId, refund_id AS refundId, amount FROM refund_links ORDER BY rowid',
    ).all<{ originalId: string; refundId: string; amount: string | null }>()
  ).results;

async function expectBalancesHold() {
  for (const accountId of [wallet, savings]) {
    const report = await checkInvariant(env.DB, { accountId });
    expect(report.ok).toBe(true);
  }
}

async function link(originalId: string, refundId: string, amount?: string | null, client = alice) {
  const res = await client.json<RefundLinkDto & { error?: string; message?: string }>('/api/refund-links', {
    body: { originalId, refundId, ...(amount !== undefined && { amount }) },
  });
  await expectBalancesHold();
  return res;
}

const linked = async (originalId: string, refundId: string, amount?: string) => {
  const res = await link(originalId, refundId, amount);
  expect(res.status).toBe(201);
  return res.body;
};

async function expectRefusal(res: Awaited<ReturnType<typeof link>>, message: RegExp) {
  expect(res.status).toBe(422);
  expect(res.body).toMatchObject({ error: 'ValidationError', message: expect.stringMatching(message) });
}

describe('POST /refund-links', () => {
  it('answers 201 with a whole-refund link and moves no balance', async () => {
    const bought = await purchase();
    const back = await credit();

    const res = await link(bought.id, back.id);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), originalId: bought.id, refundId: back.id, amount: null });
    expect(await stored()).toEqual([{ originalId: bought.id, refundId: back.id, amount: null }]);
    const account = await alice.json<{ currentBalance: string }>(`/api/accounts/${wallet}`);
    expect(account.body.currentBalance).toBe('930');
  });

  it('stores a partial share in canonical form', async () => {
    const bought = await purchase();
    const back = await credit();

    expect((await linked(bought.id, back.id, '12.50')).amount).toBe('12.5');
    expect(await stored()).toEqual([{ originalId: bought.id, refundId: back.id, amount: '12.5' }]);
  });

  it("stores an amount equal to the refund's as the whole refund", async () => {
    const bought = await purchase();
    const back = await credit();

    expect((await linked(bought.id, back.id, '30.00')).amount).toBeNull();
    expect(await stored()).toEqual([{ originalId: bought.id, refundId: back.id, amount: null }]);
  });

  it("answers 404 for an unknown transaction and for another user's, and links nothing", async () => {
    const bought = await purchase();
    const back = await credit();
    const theirs = await createAccount(bob, 'Theirs');
    const theirPurchase = await record(bob, { accountId: theirs, type: 'expense', amount: '100' });

    for (const [originalId, refundId] of [
      ['nope', back.id],
      [bought.id, 'nope'],
      [theirPurchase.id, back.id],
      [bought.id, theirPurchase.id],
    ] as const) {
      expect((await link(originalId, refundId)).status).toBe(404);
    }
    expect((await link(bought.id, back.id, undefined, bob)).status).toBe(404);
    expect(await stored()).toEqual([]);
  });

  it('answers 422 for the same transaction twice and for two of one type', async () => {
    const bought = await purchase();
    const alsoBought = await purchase();

    await expectRefusal(await link(bought.id, bought.id), /cannot refund itself/);
    await expectRefusal(await link(bought.id, alsoBought.id), /one income and one expense/);
    expect(await stored()).toEqual([]);
  });

  it('answers 422 when either side is planned', async () => {
    const bought = await purchase();
    const back = await credit();

    await expectRefusal(await link((await purchase('100', { isPlanned: true })).id, back.id), /is planned/);
    await expectRefusal(await link(bought.id, (await credit('30', { isPlanned: true })).id), /is planned/);
    expect(await stored()).toEqual([]);
  });

  it('answers 422 when either side is in the trash', async () => {
    const bought = await purchase();
    const back = await credit();
    const goneBought = await purchase();
    const goneBack = await credit();
    for (const { id } of [goneBought, goneBack]) {
      expect((await alice.request(`/api/transactions/${id}/trash`, { method: 'POST' })).status).toBeLessThan(300);
    }

    await expectRefusal(await link(goneBought.id, back.id), /in the trash/);
    await expectRefusal(await link(bought.id, goneBack.id), /in the trash/);
    expect(await stored()).toEqual([]);
  });

  it('answers 422 when either side is a transfer leg', async () => {
    const bought = await purchase();
    const back = await credit();
    const sent = await purchase();
    const received = await credit('100', { accountId: savings });
    const transfer = await alice.request('/api/transfers/link', {
      body: { expenseId: sent.id, incomeId: received.id },
    });
    expect(transfer.status).toBe(200);

    await expectRefusal(await link(sent.id, back.id), /part of a transfer/);
    await expectRefusal(await link(bought.id, received.id), /part of a transfer/);
    expect(await stored()).toEqual([]);
  });

  it('answers 422 for a chain, either way round', async () => {
    const bought = await purchase();
    const back = await credit();
    await linked(bought.id, back.id);

    // The refund as an original, then the original as a refund.
    await expectRefusal(await link(back.id, (await purchase('5')).id), /is itself a refund/);
    await expectRefusal(await link((await credit('500')).id, bought.id), /is itself refunded/);
    expect(await stored()).toHaveLength(1);
  });

  it.each(['0', '-5', '30.01'])('answers 422 for an amount of %s on a refund of 30', async (amount) => {
    const bought = await purchase();
    const back = await credit();

    await expectRefusal(await link(bought.id, back.id, amount), /above 0 and at most 30/);
    expect(await stored()).toEqual([]);
  });

  it('answers 422 for an amount that is not a decimal string', async () => {
    const bought = await purchase();
    const back = await credit();

    for (const amount of ['ten', '1e3']) expect((await link(bought.id, back.id, amount)).status).toBe(422);
    expect(await stored()).toEqual([]);
  });

  it('answers 422 for a whole-refund link beside a partial one, either way round', async () => {
    const first = await purchase();
    const second = await purchase();
    const split = await credit();
    const whole = await credit();
    await linked(first.id, split.id, '10');
    await linked(first.id, whole.id);

    await expectRefusal(await link(second.id, split.id), /as a whole/);
    await expectRefusal(await link(second.id, whole.id, '10'), /as a whole/);
    expect(await stored()).toHaveLength(2);
  });

  it('answers 409 for a pair that is already linked', async () => {
    const bought = await purchase();
    const back = await credit();
    await linked(bought.id, back.id, '10');

    const again = await link(bought.id, back.id, '5');

    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ error: 'ConflictError' });
    expect(await stored()).toHaveLength(1);
  });

  it('takes partial refunds up to the amount of the original, and not a cent more', async () => {
    const bought = await purchase('100');
    await linked(bought.id, (await credit('60')).id);
    await linked(bought.id, (await credit('50')).id, '40');

    await expectRefusal(await link(bought.id, (await credit('50')).id, '0.01'), /more than the original/);
    expect(await stored()).toHaveLength(2);
  });

  it('splits one refund across two originals up to its amount, and not a cent more', async () => {
    const first = await purchase();
    const second = await purchase();
    const third = await purchase();
    const back = await credit('30');
    await linked(first.id, back.id, '20');
    await linked(second.id, back.id, '9.99');

    await expectRefusal(await link(third.id, back.id, '0.02'), /more than the refund/);
    await linked(third.id, back.id, '0.01');
    expect(await stored()).toHaveLength(3);
  });

  it('counts a share whose refund has gone to the trash', async () => {
    const bought = await purchase('100');
    const first = await credit('80');
    await linked(bought.id, first.id);
    await alice.request(`/api/transactions/${first.id}/trash`, { method: 'POST' });

    await expectRefusal(await link(bought.id, (await credit('30')).id), /more than the original/);
    expect(await stored()).toHaveLength(1);
  });

  it('does not cap the original for a refund in another currency', async () => {
    const abroad = await createAccount(alice, 'Zloty', 'PLN');
    const bought = await purchase('100');
    const back = await credit('400', { accountId: abroad, refAmount: '100' });

    expect((await link(bought.id, back.id)).status).toBe(201);
  });
});

describe('DELETE /refund-links/:id', () => {
  const unlink = async (id: string, client = alice) => {
    const res = await client.request(`/api/refund-links/${id}`, { method: 'DELETE' });
    await expectBalancesHold();
    return res.status;
  };

  it('answers 204 and removes only that link, then 404', async () => {
    const bought = await purchase();
    const first = await linked(bought.id, (await credit()).id);
    const other = await credit();
    await linked(bought.id, other.id);

    expect(await unlink(first.id)).toBe(204);
    expect(await unlink(first.id)).toBe(404);
    expect(await stored()).toEqual([{ originalId: bought.id, refundId: other.id, amount: null }]);
  });

  it("answers 404 for another user's link and leaves it", async () => {
    const made = await linked((await purchase()).id, (await credit()).id);

    expect(await unlink(made.id, bob)).toBe(404);
    expect(await stored()).toHaveLength(1);
  });
});

describe('a refund link and its data', () => {
  const trash = (id: string) => alice.request(`/api/transactions/${id}/trash`, { method: 'POST' });

  it.each(['original', 'refund'] as const)('goes when its %s is permanently deleted', async (side) => {
    const bought = await purchase();
    const back = await credit();
    await linked(bought.id, back.id);
    const { id } = side === 'original' ? bought : back;

    await trash(id);
    expect(await stored()).toHaveLength(1);
    expect((await alice.request('/api/transactions/bulk-delete', { body: { ids: [id] } })).status).toBe(200);

    expect(await stored()).toEqual([]);
  });

  const backupOf = async (client: Client) => (await (await client.request('/api/export/backup.json')).json()) as any;

  const deleteAlice = async () => {
    const res = await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    expect(res.status).toBeLessThan(300);
  };

  const restore = async (backup: unknown) => {
    alice = await signUp('alice@example.com');
    expect((await alice.json('/api/import/backup', { body: backup })).status).toBe(201);
  };

  it('is exported with the backup, removed with the account and restored with it', async () => {
    const bought = await purchase();
    const back = await credit();
    await linked(bought.id, back.id, '10');

    const backup = await backupOf(alice);
    expect(backup.data.refundLinks).toMatchObject([{ originalId: bought.id, refundId: back.id, amount: '10' }]);
    expect((await backupOf(bob)).data.refundLinks).toEqual([]);

    await deleteAlice();
    expect(await stored()).toEqual([]);

    await restore(backup);
    expect(await stored()).toEqual([{ originalId: bought.id, refundId: back.id, amount: '10' }]);
    expect((await backupOf(alice)).data.refundLinks).toEqual([{ ...backup.data.refundLinks[0], userId: alice.userId }]);
  });

  it('is none after restoring a backup from before refund links existed', async () => {
    await linked((await purchase()).id, (await credit()).id);
    const backup = await backupOf(alice);
    delete backup.data.refundLinks;
    await deleteAlice();

    await restore(backup);

    expect(await stored()).toEqual([]);
  });

  it('is left out of a restore when the backup does not have both of its transactions', async () => {
    const bought = await purchase();
    const back = await credit();
    await linked(bought.id, back.id);
    const backup = await backupOf(alice);
    const [row] = backup.data.refundLinks;
    // Another user's transaction exists in the database, but the backup does not have it.
    const theirs = await record(bob, { accountId: await createAccount(bob, 'Theirs'), type: 'income', amount: '1' });
    backup.data.refundLinks.push({ ...row, id: 'a', refundId: theirs.id }, { ...row, id: 'b', originalId: 'gone' });
    await deleteAlice();

    await restore(backup);

    expect(await stored()).toEqual([{ originalId: bought.id, refundId: back.id, amount: null }]);
  });
});
