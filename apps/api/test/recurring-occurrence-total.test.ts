import { beforeEach, describe, expect, it } from 'vitest';

import type { RecurringPaymentDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

const createAccount = async (): Promise<string> => {
  const res = await alice.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100' },
  });
  expect(res.status).toBe(201);
  return res.body.id;
};

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  accountId = await createAccount();
});

const createRule = (name: string, endDate?: string) =>
  alice.json<RecurringPaymentDto>('/api/recurring', {
    body: { name, accountId, type: 'expense', amount: '40', unit: 'month', startDate: '2026-01-31', endDate },
  });

const totals = async () =>
  Object.fromEntries(
    (await alice.json<RecurringPaymentDto[]>('/api/recurring')).body.map((r) => [r.name, r.occurrenceTotal]),
  );

describe('occurrenceTotal', () => {
  it('counts the occurrences up to the end date when a rule is created, listed, patched or skipped', async () => {
    const plan = await createRule('Laptop', '2026-04-30');
    expect(plan.status).toBe(201);
    expect(plan.body.occurrenceTotal).toBe(4);
    expect(await totals()).toEqual({ Laptop: 4 });

    const patched = await alice.json<RecurringPaymentDto>(`/api/recurring/${plan.body.id}`, {
      method: 'PATCH',
      body: { endDate: '2026-12-31' },
    });
    expect(patched.body.occurrenceTotal).toBe(12);

    const skipped = await alice.json<RecurringPaymentDto>(`/api/recurring/${plan.body.id}/skip`, { method: 'POST' });
    expect(skipped.body.occurrenceTotal).toBe(12);
  });

  it('is null for a rule without an end date', async () => {
    const rent = await createRule('Rent');
    expect(rent.status).toBe(201);
    expect(rent.body.occurrenceTotal).toBeNull();
    expect(await totals()).toEqual({ Rent: null });

    const patched = await alice.json<RecurringPaymentDto>(`/api/recurring/${rent.body.id}`, {
      method: 'PATCH',
      body: { name: 'Flat' },
    });
    expect(patched.body.occurrenceTotal).toBeNull();

    const skipped = await alice.json<RecurringPaymentDto>(`/api/recurring/${rent.body.id}/skip`, { method: 'POST' });
    expect(skipped.body.occurrenceTotal).toBeNull();
  });
});
