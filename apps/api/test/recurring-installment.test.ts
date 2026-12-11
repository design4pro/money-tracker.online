import { beforeEach, describe, expect, it } from 'vitest';

import type { RecurringPaymentDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  const account = await alice.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '1000' },
  });
  accountId = account.body.id;
});

/** A monthly rule from 31 Jan 2099, so no occurrence is in the past. */
const createRule = (fields: Record<string, unknown> = {}) =>
  alice.json<RecurringPaymentDto>('/api/recurring', {
    body: {
      name: 'Laptop',
      accountId,
      type: 'expense',
      amount: '100',
      unit: 'month',
      startDate: '2099-01-31',
      ...fields,
    },
  });

const patch = (id: string, body: Record<string, unknown>) =>
  alice.json<RecurringPaymentDto>(`/api/recurring/${id}`, { method: 'PATCH', body });

const list = async () => (await alice.json<RecurringPaymentDto[]>('/api/recurring')).body;

describe('an installment needs an end date', () => {
  it.each([{}, { endDate: null }])('is not created without one (%o)', async (fields) => {
    const res = await createRule({ kind: 'installment', ...fields });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('an installment needs an end date');
    expect(await list()).toEqual([]);
  });

  it('is created with one', async () => {
    const res = await createRule({ kind: 'installment', endDate: '2099-12-31' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'installment', endDate: '2099-12-31', occurrenceTotal: 12 });
  });

  it('refuses to turn a rule without an end date into an installment, changing nothing', async () => {
    const { body } = await createRule({ kind: 'bill' });
    const res = await patch(body.id, { kind: 'installment', name: 'Phone' });
    expect(res).toMatchObject({ status: 422, body: { message: 'an installment needs an end date' } });
    expect(await list()).toMatchObject([{ name: 'Laptop', kind: 'bill', endDate: null }]);
  });

  it('refuses to clear the end date of an installment, changing nothing', async () => {
    const { body } = await createRule({ kind: 'installment', endDate: '2099-12-31' });
    const res = await patch(body.id, { endDate: null, name: 'Phone' });
    expect(res).toMatchObject({ status: 422, body: { message: 'an installment needs an end date' } });
    expect(await list()).toMatchObject([{ name: 'Laptop', kind: 'installment', endDate: '2099-12-31' }]);
  });

  it('accepts the kind with an end date, in the same patch or already stored', async () => {
    const open = (await createRule()).body;
    expect((await patch(open.id, { kind: 'installment', endDate: '2099-12-31' })).status).toBe(200);
    const ending = (await createRule({ name: 'Phone', endDate: '2099-06-30' })).body;
    expect((await patch(ending.id, { kind: 'installment' })).status).toBe(200);
  });

  it('lets a patch change the kind away and clear the end date together', async () => {
    const { body } = await createRule({ kind: 'installment', endDate: '2099-12-31' });
    const res = await patch(body.id, { kind: 'bill', endDate: null });
    expect(res).toMatchObject({ status: 200, body: { kind: 'bill', endDate: null } });
  });
});

describe('moving the end date of an installment', () => {
  const recordTwice = async (id: string) => {
    for (let i = 0; i < 2; i += 1) {
      expect((await alice.json(`/api/recurring/${id}/record`, { method: 'POST' })).status).toBe(200);
    }
  };

  it('is refused before a paid occurrence', async () => {
    const { body } = await createRule({ kind: 'installment', endDate: '2099-12-31' });
    await recordTwice(body.id);
    const res = await patch(body.id, { endDate: '2099-01-31' });
    expect(res).toMatchObject({
      status: 409,
      body: { message: '1 occurrence after this date has a payment; unmatch it first' },
    });
    expect(await list()).toMatchObject([{ endDate: '2099-12-31' }]);
  });

  it('restarts an ended one when it moves later', async () => {
    const { body } = await createRule({ kind: 'installment', endDate: '2099-02-28' });
    await recordTwice(body.id);
    expect(await list()).toMatchObject([{ nextDate: null }]);
    const res = await patch(body.id, { endDate: '2099-05-31' });
    expect(res).toMatchObject({ status: 200, body: { nextDate: '2099-03-31', occurrenceTotal: 5 } });
  });
});
