import { beforeEach, describe, expect, it } from 'vitest';

import type { TransactionDto, TransactionPageDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
});

describe('the occurrence a transaction pays', () => {
  it('comes back from the list and the single read, and is null on an ordinary transaction', async () => {
    const account = (
      await alice.json<{ id: string }>('/api/accounts', {
        body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '500' },
      })
    ).body;
    const rule = (
      await alice.json<{ id: string }>('/api/recurring', {
        body: {
          name: 'Rent',
          accountId: account.id,
          type: 'expense',
          amount: '120',
          unit: 'month',
          startDate: '2026-01-31',
        },
      })
    ).body;
    expect((await alice.json(`/api/recurring/${rule.id}/record`, { method: 'POST' })).status).toBe(200);
    const ordinary = await alice.json<TransactionDto>('/api/transactions', {
      body: { accountId: account.id, type: 'expense', amount: '4', time: '2026-02-01T12:00:00.000Z' },
    });
    expect(ordinary.body).toMatchObject({ recurringId: null, occurrenceDate: null });

    const { items } = (await alice.json<TransactionPageDto>('/api/transactions')).body;
    const recorded = items.find((item) => item.id !== ordinary.body.id)!;
    expect(recorded).toMatchObject({ recurringId: rule.id, occurrenceDate: '2026-01-31' });
    expect(items.find((item) => item.id === ordinary.body.id)).toMatchObject({
      recurringId: null,
      occurrenceDate: null,
    });

    // A PATCH answers with the single-transaction read.
    const read = await alice.json<TransactionDto>(`/api/transactions/${recorded.id}`, {
      method: 'PATCH',
      body: { note: 'January rent' },
    });
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ recurringId: rule.id, occurrenceDate: '2026-01-31' });
  });
});
