import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { RecurringPaymentDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
});

const createAccount = async (client: Client, initialBalance = '100'): Promise<string> => {
  const res = await client.json('/api/accounts', { body: { name: 'Wallet', currencyCode: 'USD', initialBalance } });
  expect(res.status).toBe(201);
  return res.body.id;
};

/** A monthly 40 "Rent" from 31 January 2026. */
const createRule = async (
  client: Client,
  accountId: string,
  body: Record<string, unknown> = {},
): Promise<RecurringPaymentDto> => {
  const res = await client.json<RecurringPaymentDto>('/api/recurring', {
    body: {
      name: 'Rent',
      accountId,
      type: 'expense',
      amount: '40',
      unit: 'month',
      startDate: '2026-01-31',
      ...body,
    },
  });
  expect(res.status).toBe(201);
  return res.body;
};

const record = async (client: Client, ruleId: string) => {
  const res = await client.json(`/api/recurring/${ruleId}/record`, { method: 'POST' });
  expect(res.body).toEqual({ recorded: 1 });
};

const listRules = async (client: Client) => (await client.json<RecurringPaymentDto[]>('/api/recurring')).body;

const transactionIds = async (client: Client) =>
  (await client.json<{ items: { id: string }[] }>('/api/transactions')).body.items.map((item) => item.id);

const trash = async (client: Client, id: string) => {
  expect((await client.request(`/api/transactions/${id}/trash`, { method: 'POST' })).status).toBe(204);
};

/** The occurrence marks and money fields of every transaction, trashed ones included, oldest first. */
const rows = async () =>
  (
    await env.DB.prepare(
      'SELECT id, amount, ref_amount, recurring_id, occurrence_date, deleted_at IS NOT NULL AS trashed FROM transactions ORDER BY time',
    ).all()
  ).results;
const balances = async (accountId: string) =>
  (await alice.json(`/api/accounts/${accountId}`)).body as { currentBalance: string; refCurrentBalance: string };

describe('paymentCount', () => {
  it('counts the transactions of each rule that are not in the trash, wherever a rule is answered', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, accountId, { name: 'Gym' });
    expect(rent.paymentCount).toBe(0);

    await record(alice, rent.id);
    await record(alice, rent.id);
    const countOf = async () => Object.fromEntries((await listRules(alice)).map((r) => [r.name, r.paymentCount]));
    expect(await countOf()).toEqual({ Rent: 2, Gym: 0 });

    const [newest] = await transactionIds(alice);
    await trash(alice, newest!);
    await record(alice, gym.id);
    expect(await countOf()).toEqual({ Rent: 1, Gym: 1 });

    const patched = await alice.json<RecurringPaymentDto>(`/api/recurring/${rent.id}`, {
      method: 'PATCH',
      body: { name: 'Flat' },
    });
    expect(patched.body.paymentCount).toBe(1);
    const skipped = await alice.json<RecurringPaymentDto>(`/api/recurring/${rent.id}/skip`, { method: 'POST' });
    expect(skipped.body.paymentCount).toBe(1);
  });
});

describe('deleting a recurring payment', () => {
  it('keeps its transactions, trashed ones included, and only clears their occurrence marks', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, accountId, { name: 'Gym', amount: '5' });
    await record(alice, rent.id);
    await record(alice, rent.id);
    await record(alice, gym.id);
    const second = (await rows()).find((row) => row.occurrence_date === '2026-02-28')!;
    await trash(alice, second.id as string);

    const before = await rows();
    const balanceBefore = await balances(accountId);

    expect((await alice.request(`/api/recurring/${rent.id}`, { method: 'DELETE' })).status).toBe(204);

    expect(await rows()).toEqual(
      before.map((row) => (row.recurring_id === rent.id ? { ...row, recurring_id: null, occurrence_date: null } : row)),
    );
    expect(await balances(accountId)).toEqual(balanceBefore);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
    expect((await listRules(alice)).map((r) => [r.name, r.paymentCount])).toEqual([['Gym', 1]]);
  });

  it("answers 404 for an unknown rule and for another user's, which keeps its marks", async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    await record(alice, rent.id);
    const bob = await signUp('bob@example.com');
    const before = await rows();

    for (const [client, id] of [
      [bob, rent.id],
      [alice, 'missing'],
    ] as const) {
      const res = await client.json(`/api/recurring/${id}`, { method: 'DELETE' });
      expect(res).toMatchObject({ status: 404, body: { error: 'NotFoundError' } });
    }

    expect(await rows()).toEqual(before);
    expect(await listRules(alice)).toHaveLength(1);
  });
});

describe('deleting an account that owns a recurring payment', () => {
  it('clears the marks of the payments moved to other accounts, trashed ones included', async () => {
    const accountId = await createAccount(alice);
    const otherId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, otherId, { name: 'Gym', amount: '5' });
    await record(alice, rent.id);
    await record(alice, rent.id);
    await record(alice, gym.id);
    for (const row of await rows()) {
      if (row.recurring_id !== rent.id) continue;
      const moved = await alice.request(`/api/transactions/${row.id}`, {
        method: 'PATCH',
        body: { accountId: otherId },
      });
      expect(moved.status).toBe(200);
    }
    const second = (await rows()).find((row) => row.occurrence_date === '2026-02-28')!;
    await trash(alice, second.id as string);

    const before = await rows();
    const balanceBefore = await balances(otherId);

    expect((await alice.request(`/api/accounts/${accountId}`, { method: 'DELETE' })).status).toBe(204);

    expect(await rows()).toEqual(
      before.map((row) => (row.recurring_id === rent.id ? { ...row, recurring_id: null, occurrence_date: null } : row)),
    );
    expect(await balances(otherId)).toEqual(balanceBefore);
    expect(await checkInvariant(env.DB, { accountId: otherId })).toMatchObject({ ok: true });
    expect((await listRules(alice)).map((r) => [r.name, r.paymentCount])).toEqual([['Gym', 1]]);
  });
});

describe('restoring a backup', () => {
  it('clears the marks that point at a recurring payment the file does not have, and keeps the others', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, accountId, { name: 'Gym', amount: '5' });
    await record(alice, rent.id);
    await record(alice, rent.id);
    await record(alice, gym.id);
    const second = (await rows()).find((row) => row.occurrence_date === '2026-02-28')!;
    await trash(alice, second.id as string);

    const before = await rows();
    const balanceBefore = await balances(accountId);
    const backup = (await alice.json('/api/export/backup.json')).body;
    backup.data.recurringPayments = backup.data.recurringPayments.filter((r: { id: string }) => r.id !== rent.id);
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    alice = await signUp('alice@example.com');

    expect((await alice.json('/api/import/backup', { body: backup })).status).toBe(201);

    expect(await rows()).toEqual(
      before.map((row) => (row.recurring_id === rent.id ? { ...row, recurring_id: null, occurrence_date: null } : row)),
    );
    // The restored account belongs to the new user, so only its balances compare.
    const { currentBalance, refCurrentBalance } = balanceBefore;
    expect(await balances(accountId)).toMatchObject({ currentBalance, refCurrentBalance });
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
    expect((await listRules(alice)).map((r) => [r.name, r.paymentCount])).toEqual([['Gym', 1]]);
  });
});

describe('skipping an occurrence', () => {
  const skip = (client: Client, ruleId: string) =>
    client.json<RecurringPaymentDto>(`/api/recurring/${ruleId}/skip`, { method: 'POST' });

  it('moves the cursor and answers the rule, writing no transaction', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);

    const res = await skip(alice, rent.id);

    expect(res).toEqual({ status: 200, body: { ...rent, nextDate: '2026-02-28' } });
    expect(await listRules(alice)).toEqual([res.body]);
    expect(await transactionIds(alice)).toEqual([]);
  });

  it("refuses an ended rule with nothing_to_record, and answers 404 for another user's rule", async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId, { endDate: '2026-02-01' });
    const bob = await signUp('bob@example.com');
    expect(await skip(bob, rent.id)).toMatchObject({ status: 404, body: { error: 'NotFoundError' } });

    expect((await skip(alice, rent.id)).body.nextDate).toBeNull();
    expect(await skip(alice, rent.id)).toEqual({ status: 409, body: { error: 'nothing_to_record' } });
  });

  it('applies skips that arrive together one after the other', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);

    const answers = await Promise.all([skip(alice, rent.id), skip(alice, rent.id)]);

    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect((await listRules(alice))[0]!.nextDate).toBe('2026-03-31');
  });
});
