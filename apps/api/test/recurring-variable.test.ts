import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RecurringPaymentDto } from '@mt/shared';

import { recordDueRecurring } from '../src/lib/recurring';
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
      name: 'Power',
      accountId,
      type: 'expense',
      kind: 'bill',
      amount: '40',
      unit: 'month',
      startDate: '2026-01-31',
      ...fields,
    },
  });

const list = async (client: Client = alice) => (await client.json<RecurringPaymentDto[]>('/api/recurring')).body;

const patchRule = (id: string, fields: Record<string, unknown>) =>
  alice.json<RecurringPaymentDto>(`/api/recurring/${id}`, { method: 'PATCH', body: fields });

describe('variable amount of a recurring payment', () => {
  it.each(['bill', 'installment'])('is stored on a %s created with it, the amount being the estimate', async (kind) => {
    const created = await createRule({ kind, endDate: '2026-12-31', variableAmount: true });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ kind, variableAmount: true, amount: '40' });
    expect(await list()).toMatchObject([{ variableAmount: true, amount: '40' }]);
  });

  it('is false when a rule is created without it', async () => {
    expect((await createRule()).body.variableAmount).toBe(false);
    expect((await list())[0]!.variableAmount).toBe(false);
  });

  it('is turned on and off by a patch, and kept by a patch without it', async () => {
    const { body } = await createRule();
    expect((await patchRule(body.id, { variableAmount: true })).body.variableAmount).toBe(true);
    expect((await patchRule(body.id, { name: 'Gas' })).body.variableAmount).toBe(true);
    expect((await patchRule(body.id, { variableAmount: false })).body.variableAmount).toBe(false);
  });
});

describe('what a variable amount cannot go with', () => {
  const subscription = 'a subscription has a fixed price: turn off variableAmount or change kind';
  const autoRecord = 'a variable amount cannot be recorded automatically: turn off autoRecord or variableAmount';

  it.each([
    ['a subscription', { kind: 'subscription' }, 'variableAmount', subscription],
    ['auto-record', { autoRecord: true }, 'autoRecord', autoRecord],
  ])('refuses a new variable rule with %s, naming the field', async (_, fields, field, message) => {
    const refused = await createRule({ variableAmount: true, ...fields });
    expect(refused).toMatchObject({ status: 422, body: { issues: [{ path: [field], message }] } });
    expect(await list()).toEqual([]);
  });

  it.each([
    ['kind subscription on a variable bill', { variableAmount: true }, { kind: 'subscription' }, subscription],
    ['auto-record on a variable bill', { variableAmount: true }, { autoRecord: true }, autoRecord],
    ['a variable amount on a rule with auto-record', { autoRecord: true }, { variableAmount: true }, autoRecord],
    ['a variable amount on a subscription', { kind: 'subscription' }, { variableAmount: true }, subscription],
  ])('refuses a patch giving %s and changes nothing', async (_, stored, patch, message) => {
    const { body } = await createRule(stored);
    const before = await list();
    const refused = await patchRule(body.id, { name: 'Changed', ...patch });
    expect(refused).toMatchObject({ status: 422, body: { message } });
    expect(await list()).toEqual(before);
  });

  it('accepts a patch that swaps auto-record for a variable amount in one go', async () => {
    const { body } = await createRule({ autoRecord: true });
    const swapped = await patchRule(body.id, { autoRecord: false, variableAmount: true });
    expect(swapped).toMatchObject({ status: 200, body: { autoRecord: false, variableAmount: true } });
  });
});

describe('the daily job and a variable amount', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips and logs a variable rule with auto-record written outside the API, and records the others', async () => {
    const odd = (await createRule({ startDate: '2026-01-31', variableAmount: true })).body;
    const fine = (await createRule({ name: 'Rent', startDate: '2026-01-31', autoRecord: true })).body;
    await env.DB.prepare('UPDATE recurring_payments SET auto_record = 1 WHERE id = ?').bind(odd.id).run();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await recordDueRecurring(env, '2026-01-31')).toBe(1);

    expect(warn).toHaveBeenCalledWith(`recurring payment ${odd.id} skipped: a variable amount cannot be auto-recorded`);
    const rules = await list();
    expect(rules.find((r) => r.id === odd.id)).toMatchObject({ paymentCount: 0, nextDate: '2026-01-31' });
    expect(rules.find((r) => r.id === fine.id)).toMatchObject({ paymentCount: 1, nextDate: '2026-02-28' });
  });
});

describe('variable amount in a backup', () => {
  const backupOf = async (client: Client) => (await (await client.request('/api/export/backup.json')).json()) as any;

  const restoreIntoFreshAccount = async (backup: unknown): Promise<Client> => {
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    const again = await signUp('alice@example.com');
    expect(await again.json('/api/import/backup', { body: backup })).toMatchObject({ status: 201 });
    return again;
  };

  it('is exported and restored', async () => {
    await createRule({ variableAmount: true });
    const backup = await backupOf(alice);
    expect(backup.data.recurringPayments).toMatchObject([{ name: 'Power', variableAmount: true }]);

    const again = await restoreIntoFreshAccount(backup);
    expect(await list(again)).toMatchObject([{ name: 'Power', variableAmount: true }]);
  });

  it('is false after restoring a backup made without it', async () => {
    await createRule({ variableAmount: true });
    const backup = await backupOf(alice);
    for (const row of backup.data.recurringPayments) delete row.variableAmount;

    const again = await restoreIntoFreshAccount(backup);
    expect(await list(again)).toMatchObject([{ name: 'Power', variableAmount: false }]);
  });
});
