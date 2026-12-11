import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { TransactionDto, TransferDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let wallet: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  wallet = await createAccount('Wallet');
});

async function createAccount(name: string) {
  const res = await alice.json<{ id: string }>('/api/accounts', {
    body: { name, currencyCode: 'USD', initialBalance: '1000' },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

const expense = (extra: Record<string, unknown> = {}) => ({
  accountId: wallet,
  type: 'expense',
  amount: '50',
  refAmount: '50',
  time: '2026-03-15T12:00:00.000Z',
  ...extra,
});

const paid = { originalAmount: '42.50', originalCurrencyCode: 'EUR' };
/** `paid` as it is stored: the amount in canonical form. */
const stored = { originalAmount: '42.5', originalCurrencyCode: 'EUR' };
const unset = { originalAmount: null, originalCurrencyCode: null };

const post = (extra: Record<string, unknown> = {}) =>
  alice.json<TransactionDto>('/api/transactions', { body: expense(extra) });

const create = async (extra: Record<string, unknown> = {}) => {
  const res = await post(extra);
  expect(res.status).toBe(201);
  return res.body;
};

const patch = (id: string, body: Record<string, unknown>) =>
  alice.json<TransactionDto>(`/api/transactions/${id}`, { method: 'PATCH', body });

const listed = async (id: string) => {
  const res = await alice.json<{ items: TransactionDto[] }>('/api/transactions?limit=200');
  return res.body.items.find((item) => item.id === id)!;
};

/** The balance invariant of the account, in its own currency and in the base currency. */
const expectInvariant = async (accountId: string) => {
  const report = await checkInvariant(env.DB, { accountId });
  expect(report.ok, JSON.stringify(report)).toBe(true);
};

describe('the original amount of a transaction', () => {
  it('is stored on create and returned by the transaction and the list', async () => {
    const created = await create(paid);

    expect(created).toMatchObject(stored);
    expect(await listed(created.id)).toMatchObject(stored);
  });

  it('is null when unset', async () => {
    const created = await create();
    const alsoUnset = await create(unset);

    expect(created).toMatchObject(unset);
    expect(alsoUnset).toMatchObject(unset);
    expect(await listed(created.id)).toMatchObject(unset);
  });

  it('is set, replaced, kept and cleared by an edit', async () => {
    const { id } = await create();

    expect((await patch(id, paid)).body).toMatchObject(stored);
    const replaced = { originalAmount: '180', originalCurrencyCode: 'PLN' };
    expect((await patch(id, replaced)).body).toMatchObject(replaced);
    expect((await patch(id, { note: 'dinner' })).body).toMatchObject({ ...replaced, note: 'dinner' });

    const cleared = await patch(id, unset);
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject(unset);
    expect(await listed(id)).toMatchObject(unset);
    await expectInvariant(wallet);
  });

  it('is kept when the transaction moves to another account', async () => {
    const { id } = await create(paid);
    const other = await createAccount('Other');

    expect((await patch(id, { accountId: other })).body).toMatchObject({ ...stored, accountId: other });
    await expectInvariant(wallet);
    await expectInvariant(other);
  });
});

describe('a refused original amount', () => {
  const refused: [string, Record<string, unknown>][] = [
    ['an amount without a currency', { originalAmount: '5' }],
    ['a currency without an amount', { originalCurrencyCode: 'EUR' }],
    ['a null amount beside a currency', { originalAmount: null, originalCurrencyCode: 'EUR' }],
    ['an amount beside a null currency', { originalAmount: '5', originalCurrencyCode: null }],
    ['a null amount alone', { originalAmount: null }],
    ['a null currency alone', { originalCurrencyCode: null }],
    ['an unknown currency', { originalAmount: '5', originalCurrencyCode: 'XXX' }],
    ['an amount of zero', { originalAmount: '0', originalCurrencyCode: 'EUR' }],
    ['an amount below zero', { originalAmount: '-5', originalCurrencyCode: 'EUR' }],
    ['an amount that is not a decimal', { originalAmount: 'five', originalCurrencyCode: 'EUR' }],
    ['an amount sent as a number', { originalAmount: 5, originalCurrencyCode: 'EUR' }],
  ];

  it.each(refused)('answers 422 on create for %s, and writes nothing', async (_name, body) => {
    expect((await post(body)).status).toBe(422);

    expect((await alice.json<{ items: unknown[] }>('/api/transactions')).body.items).toEqual([]);
    await expectInvariant(wallet);
  });

  it.each(refused)('answers 422 on edit for %s, and changes nothing', async (_name, body) => {
    const { id } = await create(paid);

    expect((await patch(id, { ...body, amount: '60', refAmount: '60' })).status).toBe(422);

    expect(await listed(id)).toMatchObject({ ...stored, amount: '50' });
    await expectInvariant(wallet);
  });
});

describe('figures with an original amount', () => {
  it('are the same as without one, after a create, an edit and a clear', async () => {
    const category = (await alice.json<{ id: string }>('/api/categories', { body: { name: 'Food', color: '#ff0000' } }))
      .body.id;
    const line = await alice.json<{ id: string }>('/api/budget/lines', {
      body: { name: 'Food', categoryIds: [category] },
    });
    await alice.json(`/api/budget/lines/${line.body.id}/assignments/2026-03`, {
      method: 'PUT',
      body: { amount: '200' },
    });
    const { id } = await create({ categoryId: category });
    const figures = async () => {
      const read = async (path: string) => {
        const res = await alice.json(path);
        expect(res.status, path).toBe(200);
        return res.body;
      };
      const { amount, refAmount } = await listed(id);
      const account = (await read('/api/accounts')).find((a: { id: string }) => a.id === wallet);
      return {
        amount,
        refAmount,
        balance: account.currentBalance,
        refBalance: account.refCurrentBalance,
        overview: await read('/api/analytics/overview'),
        budget: await read('/api/budget?month=2026-03'),
        summary: await read('/api/transactions/summary'),
      };
    };
    const without = await figures();
    expect(without).toMatchObject({ balance: '950', summary: { expense: '50' } });
    expect(without.budget.lines).toMatchObject([{ spent: '50' }]);

    for (const body of [paid, { originalAmount: '999999', originalCurrencyCode: 'JPY' }, unset]) {
      expect((await patch(id, body)).status).toBe(200);
      expect(await figures()).toEqual(without);
      await expectInvariant(wallet);
    }

    // A transaction created with one counts the same as one created without.
    await alice.json(`/api/transactions/${id}/trash`, { method: 'POST' });
    const withPair = await create({ categoryId: category, ...paid });
    await expectInvariant(wallet);
    expect(withPair).toMatchObject({ amount: '50', refAmount: '50' });
    expect((await alice.json('/api/budget?month=2026-03')).body).toEqual(without.budget);
    expect((await alice.json('/api/analytics/overview')).body).toEqual(without.overview);
    expect((await alice.json('/api/transactions/summary')).body).toEqual(without.summary);
  });
});

describe('an original amount and transfers', () => {
  const receive = async (accountId: string) => create({ accountId, type: 'income' });

  const pairOf = async (id: string) => {
    const { originalAmount, originalCurrencyCode } = await listed(id);
    return { originalAmount, originalCurrencyCode };
  };

  it('is kept by both legs when they are linked, edited as a transfer and unlinked', async () => {
    const savings = await createAccount('Savings');
    const sent = await create(paid);
    const received = await receive(savings);

    const link = await alice.json<TransferDto>('/api/transfers/link', {
      body: { expenseId: sent.id, incomeId: received.id },
    });
    expect(link.status).toBe(200);
    expect(await pairOf(sent.id)).toEqual(stored);
    expect(await pairOf(received.id)).toEqual(unset);

    const { transferId } = link.body;
    const edit = await alice.json(`/api/transfers/${transferId}`, {
      method: 'PATCH',
      body: { fromAmount: '70', toAmount: '70', originalAmount: '1', originalCurrencyCode: 'PLN' },
    });
    expect(edit.status).toBe(200);
    expect(await pairOf(sent.id)).toEqual(stored);
    expect(await pairOf(received.id)).toEqual(unset);

    expect((await alice.json(`/api/transfers/${transferId}/unlink`, { method: 'POST' })).status).toBe(200);
    expect(await pairOf(sent.id)).toEqual(stored);
    await expectInvariant(wallet);
    await expectInvariant(savings);
  });

  it('is not accepted when a transfer is created', async () => {
    const savings = await createAccount('Savings');

    const res = await alice.json('/api/transfers', {
      body: {
        fromAccountId: wallet,
        toAccountId: savings,
        fromAmount: '10',
        toAmount: '10',
        time: '2026-03-15T12:00:00.000Z',
        ...paid,
      },
    });
    expect(res.status).toBe(201);

    const { items } = (await alice.json<{ items: TransactionDto[] }>('/api/transactions')).body;
    expect(items).toHaveLength(2);
    for (const leg of items) expect(leg).toMatchObject(unset);
  });
});

describe('an original amount in a backup', () => {
  const backupOf = async () => (await (await alice.request('/api/export/backup.json')).json()) as any;

  const startOver = async (backup: unknown) => {
    const gone = await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    expect(gone.status).toBeLessThan(300);
    alice = await signUp('alice@example.com');
    expect((await alice.json('/api/import/backup', { body: backup })).status).toBe(201);
  };

  it('is exported and restored', async () => {
    const withPair = await create(paid);
    const without = await create();

    const backup = await backupOf();
    expect(backup.data.transactions).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: withPair.id, ...stored })]),
    );
    await startOver(backup);

    expect(await listed(withPair.id)).toMatchObject(stored);
    expect(await listed(without.id)).toMatchObject(unset);
  });

  it('is unset after restoring a backup made before it existed', async () => {
    const { id } = await create(paid);
    const backup = await backupOf();
    for (const row of backup.data.transactions) {
      delete row.originalAmount;
      delete row.originalCurrencyCode;
    }

    await startOver(backup);

    expect(await listed(id)).toMatchObject({ ...unset, amount: '50' });
  });
});
