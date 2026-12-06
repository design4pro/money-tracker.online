import { beforeEach, describe, expect, it } from 'vitest';

import type { BalanceHistoryDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await client.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100', refInitialBalance: '100', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};
const post = (client: Client, body: Record<string, unknown>) => client.json('/api/transactions', { body });
const tx = (accountId: string, type: 'income' | 'expense', amount: string, time: string, extra = {}) => ({
  accountId,
  type,
  amount,
  refAmount: amount,
  time,
  ...extra,
});
const history = async (client: Client, query = '') => {
  const res = await client.json<BalanceHistoryDto>(`/api/analytics/balance-history${query}`);
  expect(res.status).toBe(200);
  return res.body;
};
const setBase = (client: Client) => client.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
const dayOffset = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();

describe('GET /analytics/balance-history', () => {
  it('closes today at the net worth of the overview and its current trend point', async () => {
    const account = await createAccount(alice);
    await post(alice, tx(account.id, 'income', '50', dayOffset(-1)));
    // A real transaction dated next month counts from its day, not in today's balance.
    const nextMonth = new Date(Date.now());
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 15);
    await post(alice, tx(account.id, 'expense', '30', nextMonth.toISOString()));

    const body = await history(alice);
    const overview = (await alice.json('/api/analytics/overview')).body;
    expect(body.closing).toBe('150');
    expect(body.closing).toBe(overview.netWorth);
    expect(body.closing).toBe(overview.netWorthTrend.at(-1).netWorth);
    expect(body.to).toBe(dayOffset(0).slice(0, 10));
    expect(body.from).toBe(`${body.to.slice(0, 7)}-01`);
    expect(body.points).toHaveLength(Number(body.to.slice(8)));
    expect(body.points.at(-1)).toEqual({ date: body.to, balance: '150' });
    expect(body.accountId).toBeNull();
  });

  it('lists every day with the balance carried over days without transactions', async () => {
    await setBase(alice);
    const account = await createAccount(alice);
    await post(alice, tx(account.id, 'expense', '30', '2026-01-10T12:00:00.000Z'));
    await post(alice, tx(account.id, 'income', '5.5', '2026-03-03T12:00:00.000Z'));

    const body = await history(alice, '?from=2026-03-01&to=2026-03-05');
    expect(body).toMatchObject({ from: '2026-03-01', to: '2026-03-05', opening: '70', closing: '75.5', change: '5.5' });
    expect(body.points.map((p) => p.balance)).toEqual(['70', '70', '75.5', '75.5', '75.5']);
    expect(body.currencyCode).toBe('USD');
  });

  it('ignores planned and trashed transactions', async () => {
    const account = await createAccount(alice);
    await post(alice, tx(account.id, 'income', '10', '2026-01-09T12:00:00.000Z'));
    await post(alice, { ...tx(account.id, 'expense', '2', '2026-01-10T12:00:00.000Z'), isPlanned: true });
    const trashed = (await post(alice, tx(account.id, 'expense', '1', '2026-01-10T12:00:00.000Z'))).body;
    await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' });
    await post(alice, tx(account.id, 'expense', '4', '2026-01-11T12:00:00.000Z'));

    const body = await history(alice, '?from=2026-01-10&to=2026-01-12');
    expect(body.points.map((p) => p.balance)).toEqual(['110', '106', '106']);
  });

  it('leaves an excluded account out of the total but reads it alone', async () => {
    const counted = await createAccount(alice, { name: 'Counted' });
    const hidden = await createAccount(alice, { name: 'Hidden', initialBalance: '1000', refInitialBalance: '1000' });
    await alice.json(`/api/accounts/${hidden.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    await post(alice, tx(counted.id, 'expense', '10', '2026-01-10T12:00:00.000Z'));
    await post(alice, tx(hidden.id, 'expense', '5', '2026-01-10T12:00:00.000Z'));

    const range = '?from=2026-01-10&to=2026-01-10';
    expect((await history(alice, range)).closing).toBe('90');
    const alone = await history(alice, `${range}&accountId=${hidden.id}`);
    expect(alone).toMatchObject({ accountId: hidden.id, closing: '995', opening: '0' });
  });

  it('shows a foreign-currency account in the base currency, summing its ref amounts', async () => {
    await setBase(alice);
    const eur = await createAccount(alice, {
      name: 'Euro',
      currencyCode: 'EUR',
      initialBalance: '50',
      refInitialBalance: '60',
    });
    await post(alice, tx(eur.id, 'expense', '10', '2026-01-10T12:00:00.000Z', { refAmount: '12' }));

    const body = await history(alice, `?from=2026-01-10&to=2026-01-10&accountId=${eur.id}`);
    expect(body.currencyCode).toBe('USD');
    expect(body.points).toEqual([{ date: '2026-01-10', balance: '48' }]);
  });

  it('draws a flat line and a zero change for a month without transactions', async () => {
    const account = await createAccount(alice);
    await post(alice, tx(account.id, 'expense', '30', '2026-01-10T12:00:00.000Z'));

    const body = await history(alice, '?from=2026-03-01&to=2026-03-31');
    expect(body.points).toHaveLength(31);
    expect(new Set(body.points.map((p) => p.balance))).toEqual(new Set(['70']));
    expect(body).toMatchObject({ opening: '70', closing: '70', change: '0' });
  });

  it('subtracts the credit limit for the total and for one account when the setting is on', async () => {
    const card = await createAccount(alice, {
      name: 'Card',
      category: 'credit-card',
      initialBalance: '1200',
      refInitialBalance: '1200',
      creditLimit: '1000',
    });
    await post(alice, tx(card.id, 'expense', '100', '2026-02-05T12:00:00.000Z'));
    await alice.json('/api/settings', { method: 'PATCH', body: { includeCreditLimitInStats: true } });

    const range = '?from=2026-02-05&to=2026-02-05';
    expect((await history(alice, range)).closing).toBe('100');
    expect((await history(alice, `${range}&accountId=${card.id}`)).closing).toBe('100');
  });

  it('caps the end at today and gives no days for a start after today', async () => {
    await createAccount(alice);
    const today = dayOffset(0).slice(0, 10);

    const capped = await history(alice, `?from=${today}&to=${dayOffset(3).slice(0, 10)}`);
    expect(capped).toMatchObject({ from: today, to: today });
    expect(capped.points).toHaveLength(1);

    const future = await history(alice, `?from=${dayOffset(5).slice(0, 10)}`);
    expect(future.points).toEqual([]);
    expect(future).toMatchObject({ opening: '100', closing: '100', change: '0' });
  });

  it('keeps every user to their own data', async () => {
    const mine = await createAccount(alice);
    await createAccount(bob, { name: 'Bob', initialBalance: '7', refInitialBalance: '7' });

    expect((await history(bob)).closing).toBe('7');
    const res = await bob.json(`/api/analytics/balance-history?accountId=${mine.id}`);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'NotFoundError' });
    expect((await bob.json('/api/analytics/balance-history?accountId=missing')).status).toBe(404);
  });

  it('answers 422 for a bad day, a reversed range, more than 366 days and an empty account id', async () => {
    for (const query of [
      '?from=2026-02-30',
      '?from=2026-03-02&to=2026-03-01',
      '?from=2025-01-01&to=2026-01-02',
      '?from=2020-01-01',
      '?accountId=',
    ]) {
      const res = await alice.json(`/api/analytics/balance-history${query}`);
      expect(res.status, query).toBe(422);
      expect(res.body.error).toBe('validation_error');
    }
  });
});
