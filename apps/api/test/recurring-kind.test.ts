import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RecurringPaymentDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

const createAccount = async (client: Client): Promise<string> => {
  const res = await client.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100' },
  });
  expect(res.status).toBe(201);
  return res.body.id;
};

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  accountId = await createAccount(alice);
});

const createRule = (fields: Record<string, unknown> = {}) =>
  alice.json<RecurringPaymentDto>('/api/recurring', {
    body: {
      name: 'Rent',
      accountId,
      type: 'expense',
      amount: '40',
      unit: 'month',
      startDate: '2026-01-31',
      ...fields,
    },
  });

const list = async (client: Client = alice) => (await client.json<RecurringPaymentDto[]>('/api/recurring')).body;

describe('kind of a recurring payment', () => {
  it.each(['subscription', 'bill', 'installment'])('stores %s when a rule is created with it', async (kind) => {
    const created = await createRule({ kind, endDate: '2026-12-31' });
    expect(created.status).toBe(201);
    expect(created.body.kind).toBe(kind);
    expect((await list())[0]!.kind).toBe(kind);
  });

  it('is subscription when a rule is created without one, income included', async () => {
    expect((await createRule()).body.kind).toBe('subscription');
    expect((await createRule({ name: 'Salary', type: 'income', kind: 'bill' })).body.kind).toBe('bill');
  });

  it('refuses an unknown kind on create and on patch', async () => {
    expect((await createRule({ kind: 'loan' })).status).toBe(422);
    expect(await list()).toEqual([]);

    const { body } = await createRule();
    const patched = await alice.json(`/api/recurring/${body.id}`, { method: 'PATCH', body: { kind: 'loan' } });
    expect(patched.status).toBe(422);
    expect((await list())[0]!.kind).toBe('subscription');
  });

  it('is changed by a patch, kept by a patch without it, and carried by a skip', async () => {
    const { body } = await createRule();
    const patch = (fields: Record<string, unknown>) =>
      alice.json<RecurringPaymentDto>(`/api/recurring/${body.id}`, { method: 'PATCH', body: fields });

    const changed = await patch({ kind: 'bill' });
    expect(changed.status).toBe(200);
    expect(changed.body.kind).toBe('bill');
    expect((await patch({ name: 'Power' })).body.kind).toBe('bill');
    expect((await list())[0]!.kind).toBe('bill');

    const skipped = await alice.json<RecurringPaymentDto>(`/api/recurring/${body.id}/skip`, { method: 'POST' });
    expect(skipped.body.kind).toBe('bill');
  });

  it('reads a rule written without a kind, as before the migration, as subscription', async () => {
    await env.DB.prepare(
      `INSERT INTO recurring_payments (id, user_id, name, account_id, type, amount, unit, interval, start_date, next_date, created_at)
       VALUES ('old', ?, 'Rent', ?, 'expense', '40', 'month', 1, '2026-01-31', '2026-01-31', 0)`,
    )
      .bind(alice.userId, accountId)
      .run();
    expect(await list()).toMatchObject([{ id: 'old', kind: 'subscription', amount: '40' }]);
  });
});

describe('kind in a backup', () => {
  const backupOf = async (client: Client) => (await (await client.request('/api/export/backup.json')).json()) as any;

  const restoreIntoFreshAccount = async (backup: unknown): Promise<Client> => {
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    const again = await signUp('alice@example.com');
    expect(await again.json('/api/import/backup', { body: backup })).toMatchObject({ status: 201 });
    return again;
  };

  it('is exported and restored', async () => {
    await createRule({ kind: 'bill' });
    const backup = await backupOf(alice);
    expect(backup.data.recurringPayments).toMatchObject([{ name: 'Rent', kind: 'bill' }]);

    const again = await restoreIntoFreshAccount(backup);
    expect(await list(again)).toMatchObject([{ name: 'Rent', kind: 'bill' }]);
  });

  it('is subscription after restoring a backup made without it', async () => {
    await createRule({ kind: 'bill' });
    await createRule({ name: 'Gym', kind: 'installment', endDate: '2026-12-31' });
    const backup = await backupOf(alice);
    for (const row of backup.data.recurringPayments) delete row.kind;

    const again = await restoreIntoFreshAccount(backup);
    expect((await list(again)).map((r) => r.kind)).toEqual(['subscription', 'subscription']);
  });
});
