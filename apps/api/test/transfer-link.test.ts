import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { TransferDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { finishChange, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await client.json<{ id: string }>('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};

type Row = {
  id: string;
  accountId: string;
  type: 'income' | 'expense';
  amount: string;
  refAmount: string;
  time: string;
  note: string | null;
  categoryId: string | null;
  payeeId: string | null;
  tagIds: string[];
  transferId: string | null;
  transferNature: string;
};

const record = async (client: Client, body: Record<string, unknown>) => {
  const res = await client.json<Row>('/api/transactions', {
    body: { type: 'expense', amount: '10', refAmount: '10', time: '2026-01-10T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};

const link = (client: Client, expenseId: string, incomeId: string) =>
  client.json<TransferDto>('/api/transfers/link', { body: { expenseId, incomeId } });

const row = async (client: Client, id: string) => {
  const items = (await client.json<{ items: Row[] }>('/api/transactions?limit=200')).body.items;
  return items.find((item) => item.id === id)!;
};

/** The balance invariant of each account, in its own currency and in the base currency. */
const expectInvariant = async (...accountIds: string[]) => {
  for (const accountId of accountIds) {
    const report = await checkInvariant(env.DB, { accountId });
    expect(report.ok, JSON.stringify(report)).toBe(true);
  }
};

describe('POST /transfers/link', () => {
  it('makes an expense and an income on two accounts the legs of one transfer', async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const sent = await record(alice, { accountId: wallet.id, amount: '25', refAmount: '25', note: 'to savings' });
    const received = await record(alice, { accountId: savings.id, type: 'income', amount: '25', refAmount: '25' });

    const res = await link(alice, sent.id, received.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      transferId: expect.any(String),
      fromTransactionId: sent.id,
      toTransactionId: received.id,
      fromAccountId: wallet.id,
      toAccountId: savings.id,
      fromCurrencyCode: 'USD',
      toCurrencyCode: 'USD',
      fromAmount: '25',
      toAmount: '25',
      refAmount: '25',
      time: '2026-01-10T12:00:00.000Z',
      note: 'to savings',
      trashed: false,
    });
    for (const id of [sent.id, received.id]) {
      expect(await row(alice, id)).toMatchObject({
        transferId: res.body.transferId,
        transferNature: 'transfer_between_user_accounts',
      });
    }
    await expectInvariant(wallet.id, savings.id);
  });

  it("answers 404 for an unknown transaction or another user's", async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings' });
    const sent = await record(alice, { accountId: wallet.id });
    const received = await record(alice, { accountId: savings.id, type: 'income' });
    const theirs = await record(bob, { accountId: (await createAccount(bob)).id, type: 'income' });

    expect((await link(alice, sent.id, 'missing')).status).toBe(404);
    expect((await link(alice, 'missing', received.id)).status).toBe(404);
    expect((await link(alice, sent.id, theirs.id)).status).toBe(404);
    expect((await link(bob, sent.id, theirs.id)).status).toBe(404);
    expect(await row(alice, sent.id)).toMatchObject({ transferId: null });
  });

  it('answers 422 unless it gets one real, unsplit expense and one real, unsplit income on two accounts', async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings' });
    const sent = await record(alice, { accountId: wallet.id });
    const received = await record(alice, { accountId: savings.id, type: 'income' });
    const otherExpense = await record(alice, { accountId: savings.id });
    const otherIncome = await record(alice, { accountId: wallet.id, type: 'income' });
    const sameAccount = await record(alice, { accountId: wallet.id, type: 'income' });
    const planned = await record(alice, { accountId: savings.id, type: 'income', isPlanned: true });
    const trashed = await record(alice, { accountId: savings.id, type: 'income' });
    await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' });
    const split = await record(alice, { accountId: savings.id, type: 'income' });
    const splitRes = await alice.json(`/api/transactions/${split.id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: null, amount: '4' },
          { categoryId: null, amount: '6' },
        ],
      },
    });
    expect(splitRes.status).toBe(200);
    const plannedExpense = await record(alice, { accountId: wallet.id, isPlanned: true });

    const refusals: [string, string, string][] = [
      ['two expenses', sent.id, otherExpense.id],
      ['two incomes', otherIncome.id, received.id],
      ['swapped', received.id, sent.id],
      ['the same transaction', sent.id, sent.id],
      ['the same account', sent.id, sameAccount.id],
      ['a planned income', sent.id, planned.id],
      ['a planned expense', plannedExpense.id, received.id],
      ['a trashed income', sent.id, trashed.id],
      ['a split income', sent.id, split.id],
    ];
    for (const [reason, expenseId, incomeId] of refusals) {
      expect((await link(alice, expenseId, incomeId)).status, reason).toBe(422);
    }
    expect(await row(alice, sent.id)).toMatchObject({ transferId: null });
    await expectInvariant(wallet.id, savings.id);
  });

  it('answers 409 when either transaction is already a leg of a transfer, created or linked', async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings' });
    const created = await alice.json<{ fromTransactionId: string; toTransactionId: string }>('/api/transfers', {
      body: {
        fromAccountId: wallet.id,
        toAccountId: savings.id,
        fromAmount: '5',
        toAmount: '5',
        refAmount: '5',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    const sent = await record(alice, { accountId: wallet.id });
    const received = await record(alice, { accountId: savings.id, type: 'income' });
    expect((await link(alice, sent.id, received.id)).status).toBe(200);
    const freeExpense = await record(alice, { accountId: wallet.id });
    const freeIncome = await record(alice, { accountId: savings.id, type: 'income' });

    expect((await link(alice, created.body.fromTransactionId, freeIncome.id)).status).toBe(409);
    expect((await link(alice, freeExpense.id, created.body.toTransactionId)).status).toBe(409);
    expect((await link(alice, sent.id, freeIncome.id)).status).toBe(409);
    expect((await link(alice, freeExpense.id, received.id)).status).toBe(409);
    // A reason to refuse with 422 comes first.
    const planned = await record(alice, { accountId: savings.id, type: 'income', isPlanned: true });
    expect((await link(alice, sent.id, planned.id)).status).toBe(422);
    await expectInvariant(wallet.id, savings.id);
  });

  it('takes the pair out of statistics and counts it once as a transfer in the list summary', async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const food = (await alice.json<{ id: string }>('/api/categories', { body: { name: 'Food', color: '#ff0000' } }))
      .body;
    const sent = await record(alice, { accountId: wallet.id, amount: '25', refAmount: '25', categoryId: food.id });
    const received = await record(alice, { accountId: savings.id, type: 'income', amount: '25', refAmount: '25' });
    await record(alice, { accountId: wallet.id, amount: '4', refAmount: '4', categoryId: food.id });
    const overview = async () =>
      (await alice.json<{ totals: unknown; byCategory: unknown }>('/api/analytics/overview?month=2026-01&months=1'))
        .body;
    const summary = async () => (await alice.json('/api/transactions/summary')).body;
    expect((await overview()).totals).toMatchObject({ income: '25', expense: '29' });

    expect((await link(alice, sent.id, received.id)).status).toBe(200);

    expect(await overview()).toMatchObject({
      totals: { income: '0', expense: '4', net: '-4' },
      byCategory: [{ categoryId: food.id, amount: '4' }],
    });
    expect(await summary()).toEqual({ count: 2, income: '0', expense: '4', net: '-4', transfers: '25' });
    await expectInvariant(wallet.id, savings.id);
  });

  it('keeps a recorded payment the payment of its occurrence', async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const rule = await alice.json<{ id: string }>('/api/recurring', {
      body: {
        name: 'Savings plan',
        accountId: wallet.id,
        type: 'expense',
        amount: '40',
        unit: 'month',
        startDate: '2026-01-31',
      },
    });
    expect((await alice.json(`/api/recurring/${rule.body.id}/record`, { method: 'POST' })).status).toBe(200);
    type Paid = Row & { recurringId: string | null; occurrenceDate: string | null };
    const [payment] = (await alice.json<{ items: Paid[] }>('/api/transactions')).body.items;
    expect(payment).toMatchObject({ recurringId: rule.body.id, occurrenceDate: '2026-01-31' });
    const received = await record(alice, { accountId: savings.id, type: 'income', amount: '40', refAmount: '40' });

    expect((await link(alice, payment!.id, received.id)).status).toBe(200);

    expect(await row(alice, payment!.id)).toMatchObject({
      recurringId: rule.body.id,
      occurrenceDate: '2026-01-31',
      transferNature: 'transfer_between_user_accounts',
    });
    await expectInvariant(wallet.id, savings.id);
  });
});

const unlink = (client: Client, transferId: string) =>
  client.json<{ expense: Row; income: Row }>(`/api/transfers/${transferId}/unlink`, { method: 'POST' });

const createTransfer = async (client: Client, body: Record<string, unknown>) => {
  const res = await client.json<{ transferId: string; fromTransactionId: string; toTransactionId: string }>(
    '/api/transfers',
    { body: { fromAmount: '25', toAmount: '25', refAmount: '25', time: '2026-01-10T12:00:00.000Z', ...body } },
  );
  expect(res.status).toBe(201);
  return res.body;
};

describe('POST /transfers/:transferId/unlink', () => {
  it('turns a created transfer back into an uncategorised expense and income', async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const created = await createTransfer(alice, {
      fromAccountId: wallet.id,
      toAccountId: savings.id,
      note: 'to savings',
    });

    const res = await unlink(alice, created.transferId);

    expect(res.status).toBe(200);
    const half = { time: '2026-01-10T12:00:00.000Z', note: 'to savings', categoryId: null, transferId: null };
    expect(res.body).toEqual({
      expense: expect.objectContaining({
        ...half,
        id: created.fromTransactionId,
        accountId: wallet.id,
        type: 'expense',
        amount: '25',
        refAmount: '25',
        transferNature: 'not_transfer',
        tagIds: [],
        splits: [],
      }),
      income: expect.objectContaining({
        ...half,
        id: created.toTransactionId,
        accountId: savings.id,
        type: 'income',
        amount: '25',
        refAmount: '25',
        transferNature: 'not_transfer',
        tagIds: [],
        splits: [],
      }),
    });
    expect(await row(alice, created.fromTransactionId)).toMatchObject({ transferId: null });
    expect((await alice.json(`/api/transfers/${created.transferId}`)).status).toBe(404);
    await expectInvariant(wallet.id, savings.id);
  });

  it('gives a linked pair back its categories, payees and tags, and both count again in statistics', async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const food = (await alice.json<{ id: string }>('/api/categories', { body: { name: 'Food', color: '#ff0000' } }))
      .body;
    const salary = (await alice.json<{ id: string }>('/api/categories', { body: { name: 'Salary', color: '#00ff00' } }))
      .body;
    const payee = (await alice.json<{ id: string }>('/api/payees', { body: { name: 'Bank' } })).body;
    const tag = (await alice.json<{ id: string }>('/api/tags', { body: { name: 'cash' } })).body;
    const sent = await record(alice, {
      accountId: wallet.id,
      amount: '25',
      refAmount: '25',
      note: 'groceries',
      categoryId: food.id,
      payeeId: payee.id,
      tagIds: [tag.id],
    });
    const received = await record(alice, {
      accountId: savings.id,
      type: 'income',
      amount: '30',
      refAmount: '30',
      time: '2026-01-14T09:30:00.000Z',
      note: 'refund',
      categoryId: salary.id,
    });
    const overview = async () =>
      (await alice.json<{ totals: unknown; byCategory: unknown }>('/api/analytics/overview?month=2026-01&months=1'))
        .body;
    const linked = await link(alice, sent.id, received.id);
    expect(linked.status).toBe(200);
    expect((await overview()).totals).toMatchObject({ income: '0', expense: '0' });

    const res = await unlink(alice, linked.body.transferId);

    expect(res.status).toBe(200);
    const kept = ({
      transferId: _id,
      transferNature: _nature,
      updatedAt: _at,
      ...rest
    }: Row & { updatedAt?: string }) => rest;
    expect(res.body.expense).toMatchObject({ ...kept(sent), transferId: null, transferNature: 'not_transfer' });
    expect(res.body.income).toMatchObject({ ...kept(received), transferId: null, transferNature: 'not_transfer' });
    expect(await overview()).toMatchObject({
      totals: { income: '30', expense: '25', net: '5' },
      byCategory: [{ categoryId: food.id, amount: '25' }],
    });
    expect((await alice.json('/api/transactions/summary')).body).toEqual({
      count: 2,
      income: '30',
      expense: '25',
      net: '5',
      transfers: '0',
    });
    await expectInvariant(wallet.id, savings.id);
  });

  it("answers 404 for an unknown transfer or another user's, and 422 for one in the trash", async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const created = await createTransfer(alice, { fromAccountId: wallet.id, toAccountId: savings.id });

    expect((await unlink(alice, 'missing')).status).toBe(404);
    expect((await unlink(bob, created.transferId)).status).toBe(404);
    expect((await alice.json(`/api/transfers/${created.transferId}/trash`, { method: 'POST' })).status).toBe(204);
    const trashed = await alice.json<{ message: string }>(`/api/transfers/${created.transferId}/unlink`, {
      method: 'POST',
    });

    expect(trashed.status).toBe(422);
    expect(trashed.body.message).toBe('a transfer in the trash cannot be unlinked; restore it first');
    expect((await alice.json<{ trashed: boolean }>(`/api/transfers/${created.transferId}`)).body.trashed).toBe(true);
    await expectInvariant(wallet.id, savings.id);
  });
});

describe('a linked pair in two currencies', () => {
  const sentOn = '2026-01-10T12:00:00.000Z';
  const receivedOn = '2026-01-14T09:30:00.000Z';
  const account = async (id: string) =>
    (await alice.json<{ currentBalance: string; refCurrentBalance: string }>(`/api/accounts/${id}`)).body;

  beforeEach(async () => {
    const res = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'EUR' } });
    if (res.status !== 200) throw new Error(`setting the base currency failed: ${res.status}`);
    // 1 EUR buys 1.25 USD when the money leaves and 1.6 USD on the day it arrives.
    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-10', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-14', rate: '1.6' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: '2026-01-01', rate: '4.5' },
    ]);
  });

  it('keeps every field of both rows and prices the income leg from the expense at the income day', async () => {
    const wallet = await createAccount(alice);
    const zloty = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    const category = (
      await alice.json<{ id: string }>('/api/categories', { body: { name: 'Moving', color: '#ff0000' } })
    ).body;
    const payee = (await alice.json<{ id: string }>('/api/payees', { body: { name: 'Exchange office' } })).body;
    const tag = (await alice.json<{ id: string }>('/api/tags', { body: { name: 'fx' } })).body;
    const sent = await alice.json<Row>('/api/transactions', {
      body: {
        accountId: wallet.id,
        type: 'expense',
        amount: '100',
        time: sentOn,
        note: 'sold dollars',
        categoryId: category.id,
        payeeId: payee.id,
        tagIds: [tag.id],
      },
    });
    const sideline = (await alice.json<{ id: string }>('/api/categories', { body: { name: 'Side', color: '#00ff00' } }))
      .body;
    const bank = (await alice.json<{ id: string }>('/api/payees', { body: { name: 'Bank' } })).body;
    const cash = (await alice.json<{ id: string }>('/api/tags', { body: { name: 'cash' } })).body;
    const received = await alice.json<Row>('/api/transactions', {
      body: {
        accountId: zloty.id,
        type: 'income',
        amount: '400',
        time: receivedOn,
        note: 'bought zloty',
        categoryId: sideline.id,
        payeeId: bank.id,
        tagIds: [cash.id],
      },
    });
    expect(received.body).toMatchObject({ categoryId: sideline.id, payeeId: bank.id, tagIds: [cash.id] });
    // 100 USD at 1.25 and 400 PLN at 4.5, in euro.
    expect([sent.body.refAmount, received.body.refAmount]).toEqual(['80', '88.89']);

    const res = await link(alice, sent.body.id, received.body.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      fromCurrencyCode: 'USD',
      toCurrencyCode: 'PLN',
      fromAmount: '100',
      toAmount: '400',
      refAmount: '80',
      time: sentOn,
      note: 'sold dollars',
    });
    // Each row keeps what it had; the link writes only the transfer fields and the income's ref amount.
    const kept = ({
      transferId: _id,
      transferNature: _nature,
      updatedAt: _at,
      ...rest
    }: Row & { updatedAt?: string }) => rest;
    expect(await row(alice, sent.body.id)).toMatchObject(kept(sent.body));
    // The expense's 100 USD at the income day's 1.6.
    expect(await row(alice, received.body.id)).toMatchObject({ ...kept(received.body), refAmount: '62.5' });
    expect(await account(zloty.id)).toEqual(
      expect.objectContaining({ currentBalance: '400', refCurrentBalance: '62.5' }),
    );
    await expectInvariant(wallet.id, zloty.id);
  });

  it('keeps the income ref amount when there is no rate on or before the income day', async () => {
    const wallet = await createAccount(alice);
    const zloty = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    const sent = await record(alice, { accountId: wallet.id, amount: '100', refAmount: '80' });
    // No dollar rate is stored before 2026-01-10.
    const received = await record(alice, {
      accountId: zloty.id,
      type: 'income',
      amount: '400',
      refAmount: '88.89',
      time: '2026-01-05T12:00:00.000Z',
    });

    expect((await link(alice, sent.id, received.id)).status).toBe(200);

    expect(await row(alice, received.id)).toMatchObject({ refAmount: '88.89' });
    await expectInvariant(wallet.id, zloty.id);
  });

  it('sets the income ref amount a later base currency change keeps', async () => {
    const wallet = await createAccount(alice);
    const zloty = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    const sent = await record(alice, { accountId: wallet.id, amount: '100', refAmount: '80', time: sentOn });
    const received = await record(alice, {
      accountId: zloty.id,
      type: 'income',
      amount: '400',
      refAmount: '88.89',
      time: receivedOn,
    });
    expect((await link(alice, sent.id, received.id)).status).toBe(200);
    expect(await row(alice, received.id)).toMatchObject({ refAmount: '62.5' });

    const changeBase = async (baseCurrencyCode: string) => {
      const res = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode } });
      expect(res.status, baseCurrencyCode).toBeLessThan(300);
      await finishChange(alice.userId);
    };
    await changeBase('USD');
    // In dollars the income leg is worth the 100 USD that left.
    expect(await row(alice, received.id)).toMatchObject({ refAmount: '100' });
    await changeBase('EUR');

    expect(await row(alice, received.id)).toMatchObject({ refAmount: '62.5' });
    expect(await row(alice, sent.id)).toMatchObject({ refAmount: '80' });
    await expectInvariant(wallet.id, zloty.id);
  });

  it('prices the income from its own amount at its own day on unlink, and keeps the expense ref amount', async () => {
    const wallet = await createAccount(alice);
    const zloty = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    const sent = await record(alice, { accountId: wallet.id, amount: '100', refAmount: '80', time: sentOn });
    const received = await record(alice, {
      accountId: zloty.id,
      type: 'income',
      amount: '400',
      refAmount: '88.89',
      time: receivedOn,
    });
    const linked = await link(alice, sent.id, received.id);
    expect(await row(alice, received.id)).toMatchObject({ refAmount: '62.5' });

    const res = await unlink(alice, linked.body.transferId);

    expect(res.status).toBe(200);
    // 400 PLN at the 4.5 stored on or before the income day, in euro.
    expect(res.body.income).toMatchObject({ refAmount: '88.89', amount: '400', time: receivedOn });
    expect(res.body.expense).toMatchObject({ refAmount: '80', amount: '100', time: sentOn });
    expect(await account(zloty.id)).toEqual(
      expect.objectContaining({ currentBalance: '400', refCurrentBalance: '88.89' }),
    );
    await expectInvariant(wallet.id, zloty.id);
  });

  it('keeps the income ref amount on unlink when there is no rate on or before its day', async () => {
    const wallet = await createAccount(alice);
    const zloty = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    // No zloty rate is stored before 2026-01-01.
    const created = await createTransfer(alice, {
      fromAccountId: wallet.id,
      toAccountId: zloty.id,
      fromAmount: '100',
      toAmount: '400',
      refAmount: '70',
      time: '2025-12-20T12:00:00.000Z',
    });

    const res = await unlink(alice, created.transferId);

    expect(res.status).toBe(200);
    expect(res.body.income).toMatchObject({ refAmount: '70', transferId: null });
    expect(res.body.expense).toMatchObject({ refAmount: '70', transferId: null });
    await expectInvariant(wallet.id, zloty.id);
  });
});

describe('PATCH /transfers/:transferId on a linked transfer', () => {
  const sentOn = '2026-01-10T12:00:00.000Z';
  const receivedOn = '2026-01-14T09:30:00.000Z';

  beforeEach(async () => {
    const res = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'EUR' } });
    if (res.status !== 200) throw new Error(`setting the base currency failed: ${res.status}`);
    // 1 EUR buys 1.25 USD when the money leaves and 1.6 USD from the day it arrives.
    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-10', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-14', rate: '1.6' },
    ]);
  });

  /** Links 100 USD sent from Wallet on one day and received in Savings four days later, each with its own note. */
  const linkedPair = async () => {
    const wallet = await createAccount(alice);
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const sent = await record(alice, {
      accountId: wallet.id,
      amount: '100',
      refAmount: '80',
      time: sentOn,
      note: 'sent from wallet',
    });
    const received = await record(alice, {
      accountId: savings.id,
      type: 'income',
      amount: '100',
      refAmount: '62.5',
      time: receivedOn,
      note: 'arrived in savings',
    });
    const linked = await link(alice, sent.id, received.id);
    expect(linked.status).toBe(200);
    const edit = (body: Record<string, unknown>) =>
      alice.json<TransferDto>(`/api/transfers/${linked.body.transferId}`, { method: 'PATCH', body });
    return { wallet, savings, sent, received, edit };
  };

  it('writes a sent note to both legs and keeps each leg its own date', async () => {
    const { wallet, savings, sent, received, edit } = await linkedPair();

    const res = await edit({ note: 'moved to savings' });

    expect(res.status).toBe(200);
    expect(await row(alice, sent.id)).toMatchObject({ time: sentOn, note: 'moved to savings', refAmount: '80' });
    expect(await row(alice, received.id)).toMatchObject({
      time: receivedOn,
      note: 'moved to savings',
      refAmount: '62.5',
    });
    await expectInvariant(wallet.id, savings.id);
  });

  it('keeps both dates and both notes on an amount-only save and prices each leg at its own day', async () => {
    const { wallet, savings, sent, received, edit } = await linkedPair();

    const res = await edit({ fromAmount: '50', toAmount: '50' });

    expect(res.status).toBe(200);
    // 50 USD at 1.25 on the day it left and at 1.6 on the day it arrived.
    expect(await row(alice, sent.id)).toMatchObject({
      amount: '50',
      refAmount: '40',
      time: sentOn,
      note: 'sent from wallet',
    });
    expect(await row(alice, received.id)).toMatchObject({
      amount: '50',
      refAmount: '31.25',
      time: receivedOn,
      note: 'arrived in savings',
    });
    await expectInvariant(wallet.id, savings.id);
  });

  it('writes a sent date to both legs, keeps their notes and prices both at that day', async () => {
    const { wallet, savings, sent, received, edit } = await linkedPair();
    const movedOn = '2026-01-20T12:00:00.000Z';

    const res = await edit({ time: movedOn });

    expect(res.status).toBe(200);
    // The latest rate on or before 20 January is 1.6.
    expect(await row(alice, sent.id)).toMatchObject({ time: movedOn, note: 'sent from wallet', refAmount: '62.5' });
    expect(await row(alice, received.id)).toMatchObject({
      time: movedOn,
      note: 'arrived in savings',
      refAmount: '62.5',
    });
    await expectInvariant(wallet.id, savings.id);
  });

  it('writes a sent ref amount to both legs', async () => {
    const { wallet, savings, sent, received, edit } = await linkedPair();

    expect((await edit({ refAmount: '70' })).status).toBe(200);

    expect(await row(alice, sent.id)).toMatchObject({ refAmount: '70', time: sentOn });
    expect(await row(alice, received.id)).toMatchObject({ refAmount: '70', time: receivedOn });
    await expectInvariant(wallet.id, savings.id);
  });

  it('changes nothing when the edit form saves the transfer as it is', async () => {
    const { wallet, savings, sent, received, edit } = await linkedPair();
    const before = [await row(alice, sent.id), await row(alice, received.id)];

    const res = await edit({ fromAccountId: wallet.id, toAccountId: savings.id, fromAmount: '100', toAmount: '100' });

    expect(res.status).toBe(200);
    expect([await row(alice, sent.id), await row(alice, received.id)]).toEqual(before);
    await expectInvariant(wallet.id, savings.id);
  });
});

describe('linking grouped transactions', () => {
  let wallet: { id: string };
  let savings: { id: string };

  beforeEach(async () => {
    wallet = await createAccount(alice);
    savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
  });

  const expense = () => record(alice, { accountId: wallet.id });
  const income = () => record(alice, { accountId: savings.id, type: 'income' });
  const group = async (name: string, ...transactions: Row[]) => {
    const res = await alice.json<{ id: string }>('/api/transaction-groups', {
      body: { name, transactionIds: transactions.map((t) => t.id) },
    });
    expect(res.status).toBe(201);
    return res.body.id;
  };
  const groupIds = async () => (await alice.json<{ id: string }[]>('/api/transaction-groups')).body.map((g) => g.id);
  const members = async (groupId: string) =>
    (await alice.json<{ items: Row[] }>(`/api/transactions?groupId=${groupId}`)).body.items.map((t) => t.id).sort();
  const sorted = (...transactions: Row[]) => transactions.map((t) => t.id).sort();

  it.each(['expense', 'income'] as const)(
    'adds the other leg to the group when only the %s is in one',
    async (side) => {
      const sent = await expense();
      const received = await income();
      const other = await expense();
      const trip = await group('Trip', side === 'expense' ? sent : received, other);

      expect((await link(alice, sent.id, received.id)).status).toBe(200);

      expect(await members(trip)).toEqual(sorted(sent, received, other));
      await expectInvariant(wallet.id, savings.id);
    },
  );

  it('takes both legs out of their groups when the groups differ, deleting a group left with 1 transaction', async () => {
    const sent = await expense();
    const received = await income();
    const [a, b, c] = [await expense(), await expense(), await expense()];
    const kept = await group('Trip', sent, a, b);
    await group('Move', received, c);

    expect((await link(alice, sent.id, received.id)).status).toBe(200);

    expect(await groupIds()).toEqual([kept]);
    expect(await members(kept)).toEqual(sorted(a, b));
    for (const id of [sent.id, received.id, c.id]) expect(await row(alice, id)).toMatchObject({ groupId: null });
    await expectInvariant(wallet.id, savings.id);
  });

  it('leaves legs of the same group in it, and legs of no group out', async () => {
    const [sent, other] = [await expense(), await expense()];
    const [received, unrelated] = [await income(), await income()];
    const trip = await group('Trip', sent, received);

    expect((await link(alice, sent.id, received.id)).status).toBe(200);
    expect((await link(alice, other.id, unrelated.id)).status).toBe(200);

    expect(await groupIds()).toEqual([trip]);
    expect(await members(trip)).toEqual(sorted(sent, received));
  });

  /** A linked pair with only the expense in the group, which linking no longer produces but stored data can hold. */
  const halfGrouped = async (...others: Row[]) => {
    const [sent, received] = [await expense(), await income()];
    expect((await link(alice, sent.id, received.id)).status).toBe(200);
    const groupId = await group('Trip', sent, ...others);
    await env.DB.prepare('DELETE FROM transaction_group_items WHERE transaction_id = ?').bind(received.id).run();
    return { sent, received, groupId };
  };
  const remove = (groupId: string, ...transactions: Row[]) =>
    alice.json(`/api/transaction-groups/${groupId}/remove`, {
      body: { transactionIds: transactions.map((t) => t.id) },
    });

  it.each(['sent', 'received'] as const)(
    'removes the grouped leg of a transfer with one leg in the group, asked by the %s leg',
    async (asked) => {
      const others = [await expense(), await expense()];
      const pair = await halfGrouped(...others);

      expect((await remove(pair.groupId, pair[asked])).status).toBe(200);

      expect(await members(pair.groupId)).toEqual(sorted(...others));
    },
  );

  it('removes each leg of a transfer from its own group when the legs are in different ones', async () => {
    const [a, b, c, d] = [await expense(), await expense(), await expense(), await expense()];
    const { sent, received, groupId } = await halfGrouped(a, b);
    const second = await group('Move', c, d);
    await env.DB.prepare('INSERT INTO transaction_group_items (transaction_id, group_id) VALUES (?, ?)')
      .bind(received.id, second)
      .run();

    expect((await remove(groupId, sent)).status).toBe(200);
    expect(await members(second)).toEqual(sorted(received, c, d));
    expect((await remove(second, received)).status).toBe(200);

    expect(await members(groupId)).toEqual(sorted(a, b));
    expect(await members(second)).toEqual(sorted(c, d));
  });

  it.each(['sent', 'received'] as const)(
    'links without changing a full group, and removes the transfer from it asked by the %s leg',
    async (asked) => {
      const [sent, other] = [await expense(), await expense()];
      const received = await income();
      const trip = await group('Trip', sent, other);
      // A group holds at most 500 transactions: fill it through SQL.
      await env.DB.prepare(
        `INSERT INTO transactions (id, user_id, account_id, currency_code, amount, ref_amount, type, time)
         SELECT 'bulk' || value, ?, ?, 'USD', '1', '1', 'expense', 0 FROM json_each(?)`,
      )
        .bind(alice.userId, wallet.id, JSON.stringify(Array.from({ length: 498 }, (_, i) => i)))
        .run();
      await env.DB.prepare(
        "INSERT INTO transaction_group_items (transaction_id, group_id) SELECT id, ? FROM transactions WHERE id LIKE 'bulk%'",
      )
        .bind(trip)
        .run();
      const items = async () =>
        (
          await env.DB.prepare(
            'SELECT transaction_id AS id FROM transaction_group_items WHERE group_id = ? ORDER BY transaction_id',
          )
            .bind(trip)
            .all<{ id: string }>()
        ).results.map((item) => item.id);
      const full = await items();
      expect(full).toHaveLength(500);

      expect((await link(alice, sent.id, received.id)).status).toBe(200);

      expect(await items()).toEqual(full);
      expect((await remove(trip, { sent, received }[asked])).status).toBe(200);
      expect(await items()).toEqual(full.filter((id) => id !== sent.id));
    },
  );

  it('still refuses a transfer with no leg in the group', async () => {
    const [sent, received] = [await expense(), await income()];
    expect((await link(alice, sent.id, received.id)).status).toBe(200);
    const trip = await group('Trip', await expense(), await expense());

    expect(await remove(trip, sent)).toMatchObject({ status: 422, body: { error: 'not_in_group' } });
  });
});
