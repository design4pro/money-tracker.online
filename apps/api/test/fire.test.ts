import { beforeEach, describe, expect, it } from 'vitest';

import type { FireDto } from '@mt/shared/fire';

import { fetchWorker, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await client.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '0', refInitialBalance: '0', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};
const post = async (client: Client, body: Record<string, unknown>) => {
  const res = await client.json('/api/transactions', { body });
  expect(res.status).toBe(201);
  return res.body;
};
const tx = (accountId: string, type: 'income' | 'expense', amount: string, time: string, extra = {}) => ({
  accountId,
  type,
  amount,
  refAmount: amount,
  time,
  ...extra,
});
const setBase = (client: Client) => client.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'USD' } });
const fire = async (client: Client) => {
  const res = await client.json<FireDto>('/api/analytics/fire');
  expect(res.status).toBe(200);
  return res.body;
};
const overview = async (client: Client) => (await client.json('/api/analytics/overview')).body;

/** The 10th, noon (UTC), of the month `ago` months before the current one. */
const monthsAgo = (ago: number, day = 10) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - ago, day, 12)).toISOString();
};

/** `count` complete months before this one, each with `income` and `expense` on the account. */
async function seedMonths(client: Client, accountId: string, count: number, income = '3000', expense = '2000') {
  for (let ago = 1; ago <= count; ago++) {
    await post(client, tx(accountId, 'income', income, monthsAgo(ago)));
    await post(client, tx(accountId, 'expense', expense, monthsAgo(ago, 11)));
  }
}

describe('GET /analytics/fire', () => {
  it('is 401 without a session', async () => {
    const res = await fetchWorker('https://api.example.com/api/analytics/fire');
    expect(res.status).toBe(401);
  });

  it('has no data for a user without accounts', async () => {
    expect(await fire(alice)).toMatchObject({ status: 'no-data', saved: '0', monthsUsed: 0, target: null });
  });

  it('needs 3 months of income and expenses before it derives a spending', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '5000', refInitialBalance: '5000' });
    await seedMonths(alice, account.id, 2);
    expect(await fire(alice)).toMatchObject({ status: 'needs-spending', monthsUsed: 2, target: null, saved: '7000' });
  });

  it('averages the complete months: spending 24 000 a year, saving 1 000 a month, target 600 000 at 4 %', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '10000', refInitialBalance: '10000' });
    await seedMonths(alice, account.id, 4);
    const body = await fire(alice);
    expect(body).toMatchObject({
      status: 'ready',
      monthsUsed: 4,
      annualSpending: '24000',
      monthlyContribution: '1000',
      target: '600000',
      saved: '14000',
    });
    expect(body.eta!.months).toBeGreaterThan(0);
    expect(body.milestones).toHaveLength(4);
  });

  it('measures Saved as the overview net worth with several currencies, a card and the credit limit setting', async () => {
    await setBase(alice);
    const wallet = await createAccount(alice, { initialBalance: '100', refInitialBalance: '100' });
    await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '50', refInitialBalance: '60' });
    const card = await createAccount(alice, {
      name: 'Card',
      category: 'credit-card',
      initialBalance: '1200',
      refInitialBalance: '1200',
      creditLimit: '1000',
    });
    await post(alice, tx(card.id, 'expense', '300', monthsAgo(1)));
    await post(alice, tx(wallet.id, 'income', '40', monthsAgo(0, 1)));

    for (const include of [false, true]) {
      await alice.json('/api/settings', { method: 'PATCH', body: { includeCreditLimitInStats: include } });
      const body = await fire(alice);
      const worth = (await overview(alice)).netWorth;
      expect(body.saved, `credit limit ${include}`).toBe(worth);
    }
    // 100 + 40 + 60 + (900 - 1000)
    expect((await fire(alice)).saved).toBe('100');
  });

  it('counts a card below its limit as a liability that the projection keeps fixed', async () => {
    await setBase(alice);
    await alice.json('/api/settings', { method: 'PATCH', body: { includeCreditLimitInStats: true } });
    const wallet = await createAccount(alice, { initialBalance: '1000', refInitialBalance: '1000' });
    await createAccount(alice, {
      name: 'Card',
      category: 'credit-card',
      initialBalance: '400',
      refInitialBalance: '400',
      creditLimit: '1000',
    });
    await seedMonths(alice, wallet.id, 3);
    const body = await fire(alice);
    // Own funds: wallet 1000 + 3 * 1000 net, card 400 - 1000 = -600.
    expect(body.saved).toBe('3400');
    expect(body.saved).toBe((await overview(alice)).netWorth);
  });

  it('leaves out excluded accounts, transfers, planned, trashed and excluded transactions', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '10000', refInitialBalance: '10000' });
    const hidden = await createAccount(alice, { name: 'Hidden', initialBalance: '500', refInitialBalance: '500' });
    await seedMonths(alice, account.id, 3);
    const before = await fire(alice);

    await post(alice, tx(hidden.id, 'expense', '800', monthsAgo(1, 12)));
    await alice.json(`/api/accounts/${hidden.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    await post(alice, { ...tx(account.id, 'expense', '700', monthsAgo(1, 13)), isPlanned: true });
    await post(alice, tx(account.id, 'expense', '600', monthsAgo(1, 14), { excludeFromStats: true }));
    const trashed = await post(alice, tx(account.id, 'expense', '500', monthsAgo(1, 15)));
    await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' });
    const savings = await createAccount(alice, { name: 'Savings' });
    expect(
      (
        await alice.json('/api/transfers', {
          body: {
            fromAccountId: account.id,
            toAccountId: savings.id,
            fromAmount: '400',
            toAmount: '400',
            refAmount: '400',
            time: monthsAgo(1, 16),
          },
        })
      ).status,
    ).toBe(201);

    const after = await fire(alice);
    expect(after.annualSpending).toBe(before.annualSpending);
    expect(after.monthlyContribution).toBe(before.monthlyContribution);
    expect(after.monthsUsed).toBe(3);
    expect(after.saved).toBe((await overview(alice)).netWorth);
  });

  it('keeps the current month and months older than a year out of the averages', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '10000', refInitialBalance: '10000' });
    await seedMonths(alice, account.id, 3);
    const before = await fire(alice);
    await post(alice, tx(account.id, 'expense', '99999', monthsAgo(0, 1)));
    await post(alice, tx(account.id, 'expense', '99999', monthsAgo(13, 10)));
    await post(alice, tx(account.id, 'income', '99999', monthsAgo(13, 11)));
    const after = await fire(alice);
    expect(after.annualSpending).toBe(before.annualSpending);
    expect(after.monthlyContribution).toBe(before.monthlyContribution);
    expect(after.monthsUsed).toBe(3);
  });

  it('uses only the months from the first one with activity', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '1000', refInitialBalance: '1000' });
    await seedMonths(alice, account.id, 5);
    expect((await fire(alice)).monthsUsed).toBe(5);
  });

  it('follows the fire preference: the withdrawal rate and the target type move the FIRE number', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '10000', refInitialBalance: '10000' });
    await seedMonths(alice, account.id, 4);
    expect((await fire(alice)).target).toBe('600000');

    await alice.json('/api/settings/preferences', { method: 'PATCH', body: { fire: { withdrawalRatePct: 5 } } });
    expect((await fire(alice)).target).toBe('480000');
    await alice.json('/api/settings/preferences', {
      method: 'PATCH',
      body: { fire: { withdrawalRatePct: 5, targetType: 'lean', birthYear: 1990 } },
    });
    const lean = await fire(alice);
    expect(lean.target).toBe('336000');
    expect(lean.assumptions).toMatchObject({ withdrawalRatePct: 5, targetType: 'lean', birthYear: 1990 });
    expect(lean.eta!.age).not.toBeNull();

    await alice.json('/api/settings/preferences', { method: 'PATCH', body: { fire: null } });
    expect((await fire(alice)).target).toBe('600000');
  });

  it('does not change a balance or the net worth when the preference changes', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '10000', refInitialBalance: '10000' });
    await seedMonths(alice, account.id, 3);
    const worth = (await overview(alice)).netWorth;
    await alice.json('/api/settings/preferences', { method: 'PATCH', body: { fire: { expectedReturnPct: 20 } } });
    expect((await overview(alice)).netWorth).toBe(worth);
    expect((await fire(alice)).saved).toBe(worth);
  });

  it('never shows another user the data', async () => {
    await setBase(alice);
    const account = await createAccount(alice, { initialBalance: '10000', refInitialBalance: '10000' });
    await seedMonths(alice, account.id, 4);
    await alice.json('/api/settings/preferences', { method: 'PATCH', body: { fire: { withdrawalRatePct: 2 } } });
    expect(await fire(bob)).toMatchObject({
      status: 'no-data',
      saved: '0',
      monthsUsed: 0,
      assumptions: { withdrawalRatePct: 4 },
    });
  });
});
