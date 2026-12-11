import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RecurringPaymentDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { finishChange, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

const createAccount = async (client: Client): Promise<string> => {
  const res = await client.json('/api/accounts', {
    body: { name: 'Card', currencyCode: 'PLN', initialBalance: '100' },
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
      name: 'Streaming',
      accountId,
      type: 'expense',
      amount: '10',
      unit: 'month',
      startDate: '2026-01-31',
      ...fields,
    },
  });

const list = async (client: Client = alice) => (await client.json<RecurringPaymentDto[]>('/api/recurring')).body;

const patchRule = (id: string, fields: Record<string, unknown>) =>
  alice.json<RecurringPaymentDto>(`/api/recurring/${id}`, { method: 'PATCH', body: fields });

describe('currency of a new recurring payment', () => {
  it('is the one it is created with', async () => {
    const created = await createRule({ currencyCode: 'USD' });
    expect(created).toMatchObject({ status: 201, body: { currencyCode: 'USD', amount: '10' } });
    expect(await list()).toMatchObject([{ currencyCode: 'USD', amount: '10' }]);
  });

  it("is the account's when created without one", async () => {
    expect((await createRule()).body.currencyCode).toBe('PLN');
    expect((await list())[0]!.currencyCode).toBe('PLN');
  });

  it('is refused when the code is unknown, and nothing is created', async () => {
    const refused = await createRule({ currencyCode: 'XXQ' });
    expect(refused).toMatchObject({ status: 422, body: { message: 'unknown currency XXQ' } });
    expect(await list()).toEqual([]);
  });
});

describe('changing the currency of a recurring payment', () => {
  it('is refused without an amount, and changes nothing', async () => {
    const { body } = await createRule();
    const before = await list();
    const refused = await patchRule(body.id, { name: 'Changed', currencyCode: 'USD' });
    expect(refused).toMatchObject({
      status: 422,
      body: { issues: [{ path: ['amount'], message: 'send amount together with currencyCode' }] },
    });
    expect(await list()).toEqual(before);
  });

  it('changes the currency and the amount together', async () => {
    const { body } = await createRule();
    const patched = await patchRule(body.id, { currencyCode: 'USD', amount: '2.50' });
    expect(patched).toMatchObject({ status: 200, body: { currencyCode: 'USD', amount: '2.5' } });
    expect(await list()).toMatchObject([{ currencyCode: 'USD', amount: '2.5' }]);
  });

  it('is kept by a patch of the amount alone', async () => {
    const { body } = await createRule({ currencyCode: 'USD' });
    expect((await patchRule(body.id, { amount: '12' })).body).toMatchObject({ currencyCode: 'USD', amount: '12' });
  });

  it('is refused when the code is unknown, and changes nothing', async () => {
    const { body } = await createRule();
    const before = await list();
    const refused = await patchRule(body.id, { currencyCode: 'XXQ', amount: '12' });
    expect(refused).toMatchObject({ status: 422, body: { message: 'unknown currency XXQ' } });
    expect(await list()).toEqual(before);
  });
});

/** The account already exists, so its history is revalued in the background. */
const changeBaseCurrency = async (baseCurrencyCode: string) => {
  const change = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode } });
  expect(change.status).toBe(202);
  await finishChange(alice.userId);
};

describe('the base-currency amount of a recurring payment', () => {
  beforeEach(async () => {
    await storeRates(getDb(env.DB), 'frankfurter', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-01', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: '2026-01-01', rate: '4' },
    ]);
    await changeBaseCurrency('EUR');
  });

  it("is converted from the rule's currency, not the account's", async () => {
    expect((await createRule({ currencyCode: 'USD' })).body.refAmount).toBe('8');
    expect((await list())[0]!.refAmount).toBe('8');
  });

  it("is converted from the account's currency for a rule without its own", async () => {
    expect((await createRule()).body.refAmount).toBe('2.5');
  });
});

describe('currency of a recurring payment in a backup', () => {
  const backupOf = async (client: Client) => (await (await client.request('/api/export/backup.json')).json()) as any;

  const restoreIntoFreshAccount = async (backup: unknown): Promise<Client> => {
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    const again = await signUp('alice@example.com');
    expect(await again.json('/api/import/backup', { body: backup })).toMatchObject({ status: 201 });
    return again;
  };

  it('is exported and restored', async () => {
    await createRule({ currencyCode: 'USD' });
    const backup = await backupOf(alice);
    expect(backup.data.recurringPayments).toMatchObject([{ name: 'Streaming', currencyCode: 'USD' }]);

    const again = await restoreIntoFreshAccount(backup);
    expect(await list(again)).toMatchObject([{ name: 'Streaming', currencyCode: 'USD' }]);
  });

  it("is the account's after restoring a backup made without it", async () => {
    await createRule({ currencyCode: 'USD' });
    const backup = await backupOf(alice);
    for (const row of backup.data.recurringPayments) delete row.currencyCode;

    const again = await restoreIntoFreshAccount(backup);
    expect(await list(again)).toMatchObject([{ name: 'Streaming', currencyCode: 'PLN' }]);
  });
});
