import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { TransferDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { purgeExpiredTrash } from '../src/lib/purge-trash';
import { storeRates } from '../src/lib/rates';
import { recordDueRecurring } from '../src/lib/recurring';
import { refreshRates } from '../src/lib/refresh-rates';
import { ORIGIN, finishChange, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await client.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};
const expense = (accountId: string, amount: string, time = '2026-01-10T12:00:00.000Z') => ({
  accountId,
  type: 'expense',
  amount,
  refAmount: amount,
  time,
});

describe('authentication', () => {
  it('rejects every /api route without a session', async () => {
    for (const path of [
      '/api/accounts',
      '/api/categories',
      '/api/transactions',
      '/api/currencies',
      '/api/settings',
      '/api/settings/preferences',
      '/api/budget',
      '/api/goals',
      '/api/recurring',
      '/api/analytics/overview',
      '/api/analytics/balance-history',
      '/api/analytics/earliest-date',
      '/api/export/transactions.csv',
      '/api/import/batches',
      '/api/rates?base=USD&quote=EUR',
    ]) {
      const res = await SELF.fetch(`https://api.example.com${path}`);
      expect(res.status, path).toBe(401);
    }
  });

  it('keeps /health public', async () => {
    expect((await SELF.fetch('https://api.example.com/health')).status).toBe(200);
  });

  it('answers CORS preflight for a trusted origin with credentials, and not for others', async () => {
    const preflight = (origin: string) =>
      SELF.fetch('https://api.example.com/api/accounts', {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
      });
    const trusted = await preflight(ORIGIN);
    expect(trusted.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(trusted.headers.get('access-control-allow-credentials')).toBe('true');
    expect((await preflight('https://evil.example.com')).headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('currencies and settings', () => {
  it('stores the currencies a user works with, per user, and replaces the list as a whole', async () => {
    const put = (client: Client, codes: string[]) =>
      client.json('/api/settings/currencies', { method: 'PUT', body: { codes } });
    expect((await put(alice, ['PLN', 'USD', 'PLN'])).body).toEqual({ currencyCodes: ['PLN', 'USD'] });
    expect((await alice.json('/api/settings')).body.currencyCodes).toEqual(['PLN', 'USD']);
    expect((await bob.json('/api/settings')).body.currencyCodes).toEqual([]);

    expect((await put(alice, ['EUR'])).status).toBe(200);
    expect((await alice.json('/api/settings')).body.currencyCodes).toEqual(['EUR']);
    expect((await put(alice, ['ZZZ'])).status).toBe(422);
    expect((await alice.json('/api/settings')).body.currencyCodes).toEqual(['EUR']);
    expect((await put(alice, [])).status).toBe(200);
    expect((await alice.json('/api/settings')).body.currencyCodes).toEqual([]);
  });

  it('lists the seeded currencies', async () => {
    const { body } = await alice.json<{ code: string }[]>('/api/currencies');
    expect(body.map((c) => c.code)).toEqual(expect.arrayContaining(['USD', 'PLN', 'JPY']));
  });

  it('stores the base currency per user', async () => {
    expect((await alice.json('/api/settings')).body).toEqual({
      baseCurrencyCode: null,
      baseCurrencyChange: null,
      currencyCodes: [],
      includeCreditLimitInStats: false,
    });
    expect((await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } })).status).toBe(200);
    expect((await alice.json('/api/settings')).body).toEqual({
      baseCurrencyCode: 'PLN',
      baseCurrencyChange: {
        state: 'done',
        baseCurrencyCode: 'PLN',
        startedAt: expect.any(String),
        accountsDone: 0,
        accountsTotal: 0,
        skipped: 0,
      },
      currencyCodes: [],
      includeCreditLimitInStats: false,
    });
    expect((await bob.json('/api/settings')).body).toEqual({
      baseCurrencyCode: null,
      baseCurrencyChange: null,
      currencyCodes: [],
      includeCreditLimitInStats: false,
    });
    expect((await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'ZZZ' } })).status).toBe(422);
  });

  it('answers a base currency change with its status: 200 done without accounts, 202 running with them', async () => {
    const put = (body: Record<string, unknown>) => alice.json('/api/settings', { method: 'PUT', body });
    const none = await put({ baseCurrencyCode: 'PLN' });
    expect(none.status).toBe(200);
    expect(none.body).toMatchObject({ state: 'done', baseCurrencyCode: 'PLN', accountsDone: 0, accountsTotal: 0 });

    await createAccount(alice, { currencyCode: 'PLN' });
    const running = await put({ baseCurrencyCode: 'USD' });
    expect(running.status).toBe(202);
    expect(running.body).toMatchObject({ state: 'running', baseCurrencyCode: 'USD', accountsTotal: 1 });
    await finishChange(alice.userId);
    expect((await alice.json('/api/settings')).body).toMatchObject({
      baseCurrencyCode: 'USD',
      baseCurrencyChange: { state: 'done', accountsDone: 1, accountsTotal: 1 },
    });
  });

  it('refuses a base currency change while a budget amount exists unless asked to clear it', async () => {
    const put = (body: Record<string, unknown>) => alice.json('/api/settings', { method: 'PUT', body });
    await put({ baseCurrencyCode: 'USD' });
    const line = await alice.json<{ id: string }>('/api/budget/lines', {
      method: 'POST',
      body: { name: 'Food', categoryIds: [] },
    });
    const { body: budget } = await alice.json<{ month: string }>('/api/budget');
    await alice.json(`/api/budget/lines/${line.body.id}/assignments/${budget.month}`, {
      method: 'PUT',
      body: { amount: '40' },
    });

    const locked = await put({ baseCurrencyCode: 'PLN' });
    expect(locked.status).toBe(409);
    expect(locked.body).toEqual({ error: 'base_currency_locked_by_budget', count: 1 });
    expect((await alice.json('/api/settings')).body).toMatchObject({ baseCurrencyCode: 'USD' });
    // Saving the same currency is never refused; its change is done already, so nothing starts.
    expect((await put({ baseCurrencyCode: 'USD' })).status).toBe(200);

    const cleared = await put({ baseCurrencyCode: 'PLN', clearBudgetAmounts: true });
    expect(cleared.status).toBe(200);
    const assignments = await env.DB.prepare('SELECT COUNT(*) n FROM budget_assignments').first<{ n: number }>();
    expect(assignments!.n).toBe(0);
    const lines = await env.DB.prepare('SELECT COUNT(*) n FROM budget_lines').first<{ n: number }>();
    expect(lines!.n).toBe(1);
  });

  it('stores whether credit limits are subtracted per user without touching the base currency', async () => {
    const patch = (client: Client, body: Record<string, unknown>) =>
      client.json('/api/settings', { method: 'PATCH', body });
    // A first save creates the row, with no base currency chosen yet.
    expect((await patch(alice, { includeCreditLimitInStats: true })).status).toBe(200);
    expect((await alice.json('/api/settings')).body).toEqual({
      baseCurrencyCode: null,
      baseCurrencyChange: null,
      currencyCodes: [],
      includeCreditLimitInStats: true,
    });
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    expect((await alice.json('/api/settings')).body).toMatchObject({
      baseCurrencyCode: 'PLN',
      includeCreditLimitInStats: true,
    });
    // The flag changes alone: the base currency stays, and an empty body changes nothing.
    await patch(alice, { includeCreditLimitInStats: false });
    expect((await alice.json('/api/settings')).body).toMatchObject({
      baseCurrencyCode: 'PLN',
      includeCreditLimitInStats: false,
    });
    await patch(alice, { includeCreditLimitInStats: true });
    expect((await patch(alice, {})).status).toBe(200);
    expect((await alice.json('/api/settings')).body).toMatchObject({ includeCreditLimitInStats: true });
    expect((await bob.json('/api/settings')).body).toMatchObject({ includeCreditLimitInStats: false });
    expect((await patch(alice, { includeCreditLimitInStats: 'yes' })).status).toBe(422);
    expect((await patch(alice, { baseCurrencyCode: 'EUR' })).status).toBe(200);
    expect((await alice.json('/api/settings')).body).toMatchObject({ baseCurrencyCode: 'PLN' });
  });
});

describe('accounts', () => {
  it('creates an account with matching native and base balances', async () => {
    const account = await createAccount(alice, { initialBalance: '1234.5' });
    expect(account).toMatchObject({
      userId: alice.userId,
      category: 'general',
      status: 'active',
      initialBalance: '1234.5',
      currentBalance: '1234.5',
      refCurrentBalance: '1234.5',
      version: 0,
    });
  });

  it('needs a base-currency value for a foreign-currency account when no rate is known', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    const missing = await alice.json('/api/accounts', {
      body: { name: 'US', currencyCode: 'USD', initialBalance: '100' },
    });
    expect(missing.status).toBe(422);
    const ok = await alice.json('/api/accounts', {
      body: { name: 'US', currencyCode: 'USD', initialBalance: '100', refInitialBalance: '400' },
    });
    expect(ok.body).toMatchObject({ currentBalance: '100', refCurrentBalance: '400' });
  });

  it('opens a foreign-currency account with a zero balance without a rate, and names what needs one', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    for (const initialBalance of [undefined, '0', '0.00', '-0']) {
      const res = await alice.json('/api/accounts', { body: { name: 'US', currencyCode: 'USD', initialBalance } });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        initialBalance: '0',
        currentBalance: '0',
        refInitialBalance: '0',
        refCurrentBalance: '0',
      });
    }

    const balance = await alice.json('/api/accounts', {
      body: { name: 'US', currencyCode: 'USD', initialBalance: '0.01', creditLimit: '1000' },
    });
    expect(balance.status).toBe(422);
    expect(balance.body.message).toMatch(/^no exchange rate USD\/PLN on or before \d{4}-\d{2}-\d{2}; send refAmount$/);

    const limit = await alice.json('/api/accounts', {
      body: { name: 'US', currencyCode: 'USD', initialBalance: '0', creditLimit: '1000' },
    });
    expect(limit.status).toBe(422);
    expect(limit.body.message).toMatch(
      /^no exchange rate USD\/PLN on or before \d{4}-\d{2}-\d{2}; send refCreditLimit$/,
    );
    expect((await alice.json<unknown[]>('/api/accounts')).body).toHaveLength(4);
  });

  it('validates input', async () => {
    for (const body of [
      { name: '', currencyCode: 'USD' },
      { name: 'x', currencyCode: 'USD', initialBalance: '1e5' },
      { name: 'x', currencyCode: 'USD', category: 'nope' },
    ]) {
      expect((await alice.json('/api/accounts', { body })).status).toBe(422);
    }
    expect((await alice.json('/api/accounts', { body: { name: 'x', currencyCode: 'ZZZ' } })).status).toBe(422);
  });

  it("lists only the caller's accounts and hides others' by id", async () => {
    const mine = await createAccount(alice);
    const theirs = await createAccount(bob, { name: 'Bob' });
    const list = await alice.json<{ id: string }[]>('/api/accounts');
    expect(list.body.map((a) => a.id)).toEqual([mine.id]);
    expect((await alice.json(`/api/accounts/${theirs.id}`)).status).toBe(404);
    expect(
      (await alice.json(`/api/accounts/${theirs.id}`, { method: 'PATCH', body: { name: 'mine now' } })).status,
    ).toBe(404);
  });

  it('patches metadata but never the balance', async () => {
    const account = await createAccount(alice);
    const res = await alice.json(`/api/accounts/${account.id}`, {
      method: 'PATCH',
      body: { name: 'Renamed', status: 'archived', currentBalance: '999999' },
    });
    expect(res.body).toMatchObject({ name: 'Renamed', status: 'archived', currentBalance: '100' });
    expect((await alice.json(`/api/accounts/${account.id}`, { method: 'PATCH', body: {} })).status).toBe(422);
  });

  describe('credit limit', () => {
    const setBase = (code: string) => alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: code } });
    const patch = (client: Client, id: string, body: Record<string, unknown>) =>
      client.json(`/api/accounts/${id}`, { method: 'PATCH', body });
    // 1 USD = 4.5 / 1.25 = 3.6 PLN.
    const storeUsdPln = () =>
      storeRates(getDb(env.DB), 'test', [
        { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-10', rate: '1.25' },
        { baseCode: 'EUR', quoteCode: 'PLN', date: '2026-01-10', rate: '4.5' },
      ]);

    it('mirrors the limit without a base currency or in the base currency itself', async () => {
      expect(await createAccount(alice, { creditLimit: '1500.5' })).toMatchObject({
        creditLimit: '1500.5',
        refCreditLimit: '1500.5',
      });
      await setBase('USD');
      expect(await createAccount(alice, { creditLimit: '200' })).toMatchObject({
        creditLimit: '200',
        refCreditLimit: '200',
      });
      expect(await createAccount(alice)).toMatchObject({ creditLimit: '0', refCreditLimit: '0' });
    });

    it('converts the limit of a foreign-currency account at the latest rate', async () => {
      await storeUsdPln();
      await setBase('PLN');
      expect(await createAccount(alice, { creditLimit: '1000' })).toMatchObject({
        creditLimit: '1000',
        refCreditLimit: '3600',
      });
    });

    it('needs a base-currency limit when no rate is known, except for a limit of 0', async () => {
      await setBase('PLN');
      const body = { name: 'Card', currencyCode: 'USD', initialBalance: '0', refInitialBalance: '0' };
      expect((await alice.json('/api/accounts', { body: { ...body, creditLimit: '1000' } })).status).toBe(422);
      expect(
        (await alice.json('/api/accounts', { body: { ...body, creditLimit: '1000', refCreditLimit: '4000' } })).body,
      ).toMatchObject({ creditLimit: '1000', refCreditLimit: '4000' });
      expect((await alice.json('/api/accounts', { body: { ...body, creditLimit: '0' } })).body).toMatchObject({
        creditLimit: '0',
        refCreditLimit: '0',
      });
      expect((await alice.json<unknown[]>('/api/accounts')).body).toHaveLength(2);
    });

    it('takes a sent base-currency limit as it is, like refInitialBalance, in the base currency or another', async () => {
      await storeUsdPln();
      await setBase('PLN');
      const own = { name: 'Card', currencyCode: 'PLN', creditLimit: '1000', refInitialBalance: '7' };
      expect((await alice.json('/api/accounts', { body: { ...own, refCreditLimit: '999' } })).body).toMatchObject({
        creditLimit: '1000',
        refCreditLimit: '999',
        refInitialBalance: '7',
      });
      expect(await createAccount(alice, { currencyCode: 'PLN', creditLimit: '1000' })).toMatchObject({
        refCreditLimit: '1000',
      });
      const foreign = { name: 'Card', currencyCode: 'USD', creditLimit: '1000', refInitialBalance: '7' };
      expect((await alice.json('/api/accounts', { body: { ...foreign, refCreditLimit: '3500' } })).body).toMatchObject({
        creditLimit: '1000',
        refCreditLimit: '3500',
        refInitialBalance: '7',
      });
    });

    it('refuses a negative limit', async () => {
      const refused = await alice.json('/api/accounts', {
        body: { name: 'x', currencyCode: 'USD', creditLimit: '-1' },
      });
      expect(refused.status).toBe(422);
      expect(refused.body.issues).toMatchObject([{ path: ['creditLimit'], message: 'must not be negative' }]);
      expect(
        (await alice.json('/api/accounts', { body: { name: 'x', currencyCode: 'USD', refCreditLimit: '-1' } })).status,
      ).toBe(422);
    });

    it('takes a negative zero as a limit of 0', async () => {
      expect(await createAccount(alice, { creditLimit: '-0', refCreditLimit: '-0.00' })).toMatchObject({
        creditLimit: '0',
        refCreditLimit: '0',
      });
      const account = await createAccount(alice, { creditLimit: '50' });
      const res = await patch(alice, account.id, { creditLimit: '-0.0' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ creditLimit: '0', refCreditLimit: '0' });
    });

    it('changes the limit and its base-currency value together, with other fields', async () => {
      await storeUsdPln();
      await setBase('PLN');
      const account = await createAccount(alice);
      const res = await patch(alice, account.id, { creditLimit: '250.5', name: 'Card' });
      expect(res.status).toBe(200);
      // 250.5 USD at 3.6 is 901.8 PLN; the balances and version stay as they were.
      expect(res.body).toMatchObject({
        name: 'Card',
        creditLimit: '250.5',
        refCreditLimit: '901.8',
        currentBalance: '100',
        refCurrentBalance: '360',
        version: 0,
      });
      expect((await patch(alice, account.id, { creditLimit: '0' })).body).toMatchObject({
        name: 'Card',
        creditLimit: '0',
        refCreditLimit: '0',
      });
    });

    it("answers 404 for another user's account, 422 for a negative limit or a missing rate, and changes nothing", async () => {
      const theirs = await createAccount(bob, { creditLimit: '100' });
      expect((await patch(alice, theirs.id, { creditLimit: '5' })).status).toBe(404);
      expect((await patch(alice, 'missing', { creditLimit: '5' })).status).toBe(404);
      expect((await bob.json(`/api/accounts/${theirs.id}`)).body.creditLimit).toBe('100');

      const mine = await createAccount(alice, { creditLimit: '100' });
      expect((await patch(alice, mine.id, { creditLimit: '-5' })).status).toBe(422);
      expect((await patch(alice, mine.id, { creditLimit: '1e3' })).status).toBe(422);
      await setBase('PLN');
      const noRate = await patch(alice, mine.id, { creditLimit: '300', name: 'Renamed' });
      expect(noRate.status).toBe(422);
      expect(noRate.body.message).toMatch(/no exchange rate USD\/PLN/);
      expect((await alice.json(`/api/accounts/${mine.id}`)).body).toMatchObject({
        name: 'Wallet',
        creditLimit: '100',
        refCreditLimit: '100',
      });
    });

    it('keeps the old limit when the other fields fail to save', async () => {
      const account = await createAccount(alice, { creditLimit: '100' });
      await env.DB.prepare(
        `CREATE TRIGGER refuse_boom BEFORE UPDATE OF name ON accounts WHEN NEW.name = 'Boom'
         BEGIN SELECT RAISE(ABORT, 'refused'); END`,
      ).run();
      try {
        expect((await patch(alice, account.id, { creditLimit: '300', name: 'Boom' })).status).toBe(500);
      } finally {
        await env.DB.prepare('DROP TRIGGER refuse_boom').run();
      }
      expect((await alice.json(`/api/accounts/${account.id}`)).body).toMatchObject({
        name: 'Wallet',
        creditLimit: '100',
        refCreditLimit: '100',
      });
    });
  });
});

describe('categories', () => {
  type Category = { id: string; name: string; parentId: string | null; key: string | null };
  const create = async (client: Client, name: string, parentId?: string) =>
    (await client.json<Category>('/api/categories', { body: { name, color: '#ff0000', parentId } })).body;
  const list = async (client: Client) => (await client.json<Category[]>('/api/categories')).body;

  it('starts every user with the starter set, subcategories included', async () => {
    const categories = await list(alice);
    const food = categories.find((c) => c.key === 'food')!;
    expect(categories.find((c) => c.key === 'groceries')!.parentId).toBe(food.id);
    expect(await list(bob)).not.toEqual(
      expect.arrayContaining(categories.map((c) => expect.objectContaining({ id: c.id }))),
    );
  });

  it('creates, nests, updates and deletes', async () => {
    const parent = await create(alice, 'Pets');
    const child = await create(alice, 'Vet', parent.id);
    expect(child.parentId).toBe(parent.id);

    const renamed = await alice.json(`/api/categories/${child.id}`, { method: 'PATCH', body: { name: 'Doctor' } });
    expect(renamed.body.name).toBe('Doctor');

    expect((await alice.json(`/api/categories/${child.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json(`/api/categories/${parent.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await list(alice)).map((c) => c.name)).not.toContain('Pets');
  });

  it('limits nesting to three levels and refuses loops and bad parents', async () => {
    const a = await create(alice, 'A');
    const b = await create(alice, 'B', a.id);
    const c = await create(alice, 'C', b.id);
    expect(
      (await alice.json('/api/categories', { body: { name: 'D', color: '#000000', parentId: c.id } })).status,
    ).toBe(422);

    const move = (id: string, parentId: string | null) =>
      alice.json(`/api/categories/${id}`, { method: 'PATCH', body: { parentId } });
    expect((await move(a.id, c.id)).status).toBe(422); // under its own subcategory
    expect((await move(a.id, a.id)).status).toBe(422); // under itself
    const other = await create(alice, 'Other');
    expect((await move(other.id, b.id)).status).toBe(200); // level 3 is fine
    expect((await move(a.id, other.id)).status).toBe(422); // a's subtree would reach level 5
    expect((await move(c.id, null)).body.parentId).toBeNull(); // back to a root
  });

  it('validates colors and parents, and isolates users', async () => {
    expect((await alice.json('/api/categories', { body: { name: 'x', color: 'red' } })).status).toBe(422);
    const bobs = await create(bob, 'Bob');
    expect(
      (await alice.json('/api/categories', { body: { name: 'x', color: '#000000', parentId: bobs.id } })).status,
    ).toBe(422);
    expect((await alice.json(`/api/categories/${bobs.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await alice.json(`/api/categories/${bobs.id}/transaction-count`)).status).toBe(404);
  });

  it('refuses to delete a category with subcategories or with transactions until they are reassigned', async () => {
    const parent = await create(alice, 'Parent');
    const child = await create(alice, 'Child', parent.id);
    const target = await create(alice, 'Target');
    const account = await createAccount(alice);
    const tx = (await alice.json('/api/transactions', { body: { ...expense(account.id, '5'), categoryId: child.id } }))
      .body;

    expect((await alice.json(`/api/categories/${parent.id}`, { method: 'DELETE' })).status).toBe(409);
    expect((await alice.json(`/api/categories/${child.id}/transaction-count`)).body).toEqual({ count: 1 });

    const blocked = await alice.json(`/api/categories/${child.id}`, { method: 'DELETE' });
    expect(blocked).toMatchObject({ status: 409, body: { error: 'category_has_transactions', transactionCount: 1 } });
    expect((await alice.json(`/api/categories/${child.id}?replaceWith=${child.id}`, { method: 'DELETE' })).status).toBe(
      422,
    );
    expect((await alice.json(`/api/categories/${child.id}?replaceWith=missing`, { method: 'DELETE' })).status).toBe(
      422,
    );

    expect(
      (await alice.json(`/api/categories/${child.id}?replaceWith=${target.id}`, { method: 'DELETE' })).status,
    ).toBe(204);
    const moved = (await alice.json<{ items: { id: string; categoryId: string | null }[] }>('/api/transactions')).body
      .items;
    expect(moved.find((t) => t.id === tx.id)!.categoryId).toBe(target.id);

    expect((await alice.json(`/api/categories/${target.id}?replaceWith=none`, { method: 'DELETE' })).status).toBe(204);
    const cleared = (await alice.json<{ items: { id: string; categoryId: string | null }[] }>('/api/transactions')).body
      .items;
    expect(cleared.find((t) => t.id === tx.id)!.categoryId).toBeNull();
  });

  it('protects internal categories', async () => {
    await env.DB.prepare(
      "INSERT INTO categories (id, user_id, name, color, type) VALUES ('internal1', ?, 'Transfer', '#111111', 'internal')",
    )
      .bind(alice.userId)
      .run();
    expect((await alice.json('/api/categories/internal1', { method: 'PATCH', body: { name: 'x' } })).status).toBe(403);
    expect((await alice.json('/api/categories/internal1', { method: 'DELETE' })).status).toBe(403);
    expect(
      (await alice.json('/api/categories', { body: { name: 'x', color: '#000000', parentId: 'internal1' } })).status,
    ).toBe(422);
  });

  it("does not let a transaction use another user's category", async () => {
    const bobs = await create(bob, 'Secret');
    const account = await createAccount(alice);
    expect(
      (await alice.json('/api/transactions', { body: { ...expense(account.id, '5'), categoryId: bobs.id } })).status,
    ).toBe(404);
    const tx = (await alice.json('/api/transactions', { body: expense(account.id, '5') })).body;
    expect(
      (await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { categoryId: bobs.id } })).status,
    ).toBe(404);
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('95');
  });
});

describe('transactions', () => {
  it('moves the balance through the ledger and returns the stored row', async () => {
    const account = await createAccount(alice);
    const res = await alice.json('/api/transactions', { body: expense(account.id, '30.5') });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ accountId: account.id, type: 'expense', amount: '30.5', currencyCode: 'USD' });
    expect((await alice.json(`/api/accounts/${account.id}`)).body).toMatchObject({
      currentBalance: '69.5',
      version: 1,
    });
  });

  it('answers 404 for another user, 422 for bad amounts, and changes nothing', async () => {
    const theirs = await createAccount(bob);
    expect((await alice.json('/api/transactions', { body: expense(theirs.id, '5') })).status).toBe(404);
    const mine = await createAccount(alice);
    for (const amount of ['0', '-5', '1e3', 'abc']) {
      expect((await alice.json('/api/transactions', { body: expense(mine.id, amount) })).status, amount).toBe(422);
    }
    expect((await alice.json(`/api/accounts/${mine.id}`)).body.currentBalance).toBe('100');
    expect((await bob.json(`/api/accounts/${theirs.id}`)).body.currentBalance).toBe('100');
  });

  it('stores excludeFromStats without moving the balance and flips it both ways', async () => {
    const account = await createAccount(alice);
    const tx = (
      await alice.json('/api/transactions', { body: { ...expense(account.id, '30'), excludeFromStats: true } })
    ).body;
    expect(tx.excludeFromStats).toBe(true);
    const listed = (await alice.json<{ items: { id: string; excludeFromStats: boolean }[] }>('/api/transactions')).body
      .items;
    expect(listed.find((t) => t.id === tx.id)?.excludeFromStats).toBe(true);
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('70');

    const off = await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { excludeFromStats: false } });
    expect(off.body.excludeFromStats).toBe(false);
    const on = await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    expect(on.body.excludeFromStats).toBe(true);
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('70');
    expect((await alice.json('/api/transactions', { body: expense(account.id, '1') })).body.excludeFromStats).toBe(
      false,
    );
  });

  it('confirms a planned transaction with a future date: it moves the balance once confirmed', async () => {
    const account = await createAccount(alice);
    const planned = (await alice.json('/api/transactions', { body: { ...expense(account.id, '40'), isPlanned: true } }))
      .body;
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('100');
    const now = new Date().toISOString();
    const res = await alice.json(`/api/transactions/${planned.id}`, {
      method: 'PATCH',
      body: { isPlanned: false, time: now },
    });
    expect(res.body).toMatchObject({ isPlanned: false, time: now });
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('60');
  });

  it('refuses to make a real transaction planned again: 422, balance and row unchanged', async () => {
    const account = await createAccount(alice);
    const tx = (await alice.json('/api/transactions', { body: expense(account.id, '40') })).body;
    const res = await alice.json(`/api/transactions/${tx.id}`, {
      method: 'PATCH',
      body: { isPlanned: true, note: 'changed' },
    });
    expect(res).toMatchObject({ status: 422, body: { error: 'planned_flip_not_allowed' } });
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('60');
    expect((await alice.json('/api/transactions')).body.items).toMatchObject([
      { id: tx.id, isPlanned: false, note: tx.note, updatedAt: tx.updatedAt },
    ]);
    const same = await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { isPlanned: false } });
    expect(same.status).toBe(200);
  });

  it('trashes and restores, with the trash listed separately', async () => {
    const account = await createAccount(alice);
    const tx = (await alice.json('/api/transactions', { body: expense(account.id, '40') })).body;

    expect((await alice.json(`/api/transactions/${tx.id}/trash`, { method: 'POST' })).status).toBe(204);
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('100');
    expect((await alice.json('/api/transactions')).body.items).toHaveLength(0);
    expect((await alice.json('/api/transactions?trashed=true')).body.items).toHaveLength(1);

    expect((await alice.json(`/api/transactions/${tx.id}/restore`, { method: 'POST' })).status).toBe(204);
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('60');
    expect((await bob.json(`/api/transactions/${tx.id}/trash`, { method: 'POST' })).status).toBe(404);
  });

  it('edits a transaction and moves the balance by the difference', async () => {
    const account = await createAccount(alice);
    const tx = (await alice.json('/api/transactions', { body: expense(account.id, '40') })).body;
    const res = await alice.json(`/api/transactions/${tx.id}`, {
      method: 'PATCH',
      body: { amount: '15', refAmount: '15', note: 'fixed' },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ amount: '15', note: 'fixed', accountId: account.id });
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('85');
    expect((await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { amount: '-1' } })).status).toBe(
      422,
    );
    expect((await bob.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { note: 'x' } })).status).toBe(404);
  });

  it('moves a transaction to another account and recomputes the base value across currencies', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-01', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: '2026-01-01', rate: '4.5' },
    ]);
    const usd = await createAccount(alice, { initialBalance: '100', refInitialBalance: '360' });
    const pln = await createAccount(alice, { currencyCode: 'PLN', initialBalance: '1000' });
    const { refAmount: _explicit, ...withoutRef } = expense(usd.id, '10');
    const tx = (await alice.json('/api/transactions', { body: withoutRef })).body;
    expect(tx.refAmount).toBe('36');

    const same = await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { accountId: pln.id } });
    expect(same.status).toBe(422); // another currency needs an amount

    const moved = await alice.json(`/api/transactions/${tx.id}`, {
      method: 'PATCH',
      body: { accountId: pln.id, amount: '36' },
    });
    expect(moved.body).toMatchObject({ accountId: pln.id, currencyCode: 'PLN', amount: '36', refAmount: '36' });
    expect((await alice.json(`/api/accounts/${usd.id}`)).body.currentBalance).toBe('100');
    expect((await alice.json(`/api/accounts/${pln.id}`)).body.currentBalance).toBe('964');

    const bobs = await createAccount(bob);
    expect(
      (await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { accountId: bobs.id } })).status,
    ).toBe(404);
  });

  it('pages newest first with a cursor and filters by account', async () => {
    const a = await createAccount(alice);
    const b = await createAccount(alice, { name: 'Other' });
    for (let day = 1; day <= 5; day++) {
      await alice.json('/api/transactions', { body: expense(a.id, '1', `2026-01-0${day}T12:00:00.000Z`) });
    }
    await alice.json('/api/transactions', { body: expense(b.id, '1', '2026-01-09T12:00:00.000Z') });

    const first = (await alice.json(`/api/transactions?accountId=${a.id}&limit=2`)).body;
    expect(first.items.map((t: { time: string }) => t.time.slice(0, 10))).toEqual(['2026-01-05', '2026-01-04']);
    const second = (await alice.json(`/api/transactions?accountId=${a.id}&limit=2&cursor=${first.nextCursor}`)).body;
    expect(second.items.map((t: { time: string }) => t.time.slice(0, 10))).toEqual(['2026-01-03', '2026-01-02']);
    const last = (await alice.json(`/api/transactions?accountId=${a.id}&limit=2&cursor=${second.nextCursor}`)).body;
    expect(last.items).toHaveLength(1);
    expect(last.nextCursor).toBeNull();
    expect((await alice.json('/api/transactions?limit=500')).status).toBe(422);
  });

  it('transfers between accounts atomically', async () => {
    const a = await createAccount(alice, { initialBalance: '100' });
    const b = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const res = await alice.json('/api/transfers', {
      body: {
        fromAccountId: a.id,
        toAccountId: b.id,
        fromAmount: '25',
        toAmount: '25',
        refAmount: '25',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    expect(res.status).toBe(201);
    expect((await alice.json(`/api/accounts/${a.id}`)).body.currentBalance).toBe('75');
    expect((await alice.json(`/api/accounts/${b.id}`)).body.currentBalance).toBe('25');

    const same = await alice.json('/api/transfers', {
      body: {
        fromAccountId: a.id,
        toAccountId: a.id,
        fromAmount: '1',
        toAmount: '1',
        refAmount: '1',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    expect(same.status).toBe(422);
  });
});

describe('saving a transaction with its payee and tags', () => {
  const payee = async (client: Client, name: string) =>
    (await client.json('/api/payees', { body: { name } })).body as { id: string };
  const tag = async (client: Client, name: string) =>
    (await client.json('/api/tags', { body: { name } })).body as { id: string };
  const rows = async (client: Client) =>
    (await client.json<{ items: { id: string; payeeId: string | null; tagIds: string[] }[] }>('/api/transactions')).body
      .items;

  it('creates the row with payee and tags in one request, and answers with them', async () => {
    const account = await createAccount(alice);
    const shop = await payee(alice, 'Shop');
    const [one, two] = [await tag(alice, 'one'), await tag(alice, 'two')];
    const res = await alice.json('/api/transactions', {
      body: { ...expense(account.id, '5'), payeeId: shop.id, tagIds: [one.id, two.id, one.id] },
    });
    expect(res.status).toBe(201);
    const wanted = [one.id, two.id].sort();
    expect(res.body.payeeId).toBe(shop.id);
    expect([...res.body.tagIds].sort()).toEqual(wanted);
    const [listed] = await rows(alice);
    expect(listed).toMatchObject({ id: res.body.id, payeeId: shop.id });
    expect([...listed!.tagIds].sort()).toEqual(wanted);

    // A body without the new fields still works.
    const plain = await alice.json('/api/transactions', { body: expense(account.id, '1') });
    expect(plain.body).toMatchObject({ payeeId: null, tagIds: [] });
  });

  it('edits fields, payee and tags in one request, and clears them with null and []', async () => {
    const account = await createAccount(alice);
    const shop = await payee(alice, 'Shop');
    const one = await tag(alice, 'one');
    const created = (
      await alice.json('/api/transactions', {
        body: { ...expense(account.id, '5'), payeeId: shop.id, tagIds: [one.id] },
      })
    ).body;

    const edited = await alice.json(`/api/transactions/${created.id}`, {
      method: 'PATCH',
      body: { amount: '8', refAmount: '8', note: 'x', payeeId: null, tagIds: [] },
    });
    expect(edited.body).toMatchObject({ amount: '8', note: 'x', payeeId: null, tagIds: [] });
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('92');

    const labelled = await alice.json(`/api/transactions/${created.id}`, {
      method: 'PATCH',
      body: { payeeId: shop.id, tagIds: [one.id] },
    });
    expect(labelled.body).toMatchObject({ amount: '8', payeeId: shop.id, tagIds: [one.id] });
  });

  it("answers 404 for another user's payee, tag and category, and writes nothing", async () => {
    const account = await createAccount(alice);
    const theirPayee = await payee(bob, 'Theirs');
    const theirTag = await tag(bob, 'theirs');
    const theirCategory = (await bob.json('/api/categories', { body: { name: 'Theirs', color: '#ff0000' } })).body;
    for (const extra of [{ payeeId: theirPayee.id }, { tagIds: [theirTag.id] }, { categoryId: theirCategory.id }]) {
      expect((await alice.json('/api/transactions', { body: { ...expense(account.id, '5'), ...extra } })).status).toBe(
        404,
      );
    }
    expect(await rows(alice)).toEqual([]);
    expect((await alice.json(`/api/accounts/${account.id}`)).body).toMatchObject({ currentBalance: '100', version: 0 });

    const mine = (await alice.json('/api/transactions', { body: expense(account.id, '5') })).body;
    for (const extra of [{ payeeId: theirPayee.id }, { tagIds: [theirTag.id] }, { categoryId: theirCategory.id }]) {
      const res = await alice.json(`/api/transactions/${mine.id}`, {
        method: 'PATCH',
        body: { amount: '9', ...extra },
      });
      expect(res.status).toBe(404);
    }
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('95');
    expect(await rows(alice)).toMatchObject([{ payeeId: null, tagIds: [] }]);
  });

  it('prices the amount in the ledger when no refAmount is sent', async () => {
    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-10', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: '2026-01-10', rate: '4.5' },
    ]);
    const account = await createAccount(alice, { refInitialBalance: '360' });
    const { refAmount: _unused, ...body } = expense(account.id, '10');
    const created = (await alice.json('/api/transactions', { body })).body;
    expect(created.refAmount).toBe('36');
    const edited = await alice.json(`/api/transactions/${created.id}`, { method: 'PATCH', body: { amount: '20' } });
    expect(edited.body.refAmount).toBe('72');
  });
});

describe('rates', () => {
  const store = (base: string, quote: string, date: string, rate: string) =>
    storeRates(getDb(env.DB), 'test', [{ baseCode: base, quoteCode: quote, date, rate }]);

  it('answers the newest quote on or before the day, 1 for the same currency, and 404 without one', async () => {
    await store('USD', 'EUR', '2026-01-01', '0.9');
    await store('USD', 'EUR', '2026-01-10', '0.8');
    expect((await alice.json('/api/rates?base=USD&quote=EUR&date=2026-01-05')).body).toMatchObject({
      date: '2026-01-01',
      rate: '0.9',
    });
    expect((await alice.json('/api/rates?base=USD&quote=EUR&date=2026-02-01')).body.rate).toBe('0.8');
    expect((await alice.json('/api/rates?base=USD&quote=USD')).body.rate).toBe('1');
    expect((await alice.json('/api/rates?base=USD&quote=EUR&date=2025-12-31')).status).toBe(404);
    expect((await alice.json('/api/rates?base=USD&quote=EUR&date=nope')).status).toBe(422);
  });

  it('inverts a pair stored in the other direction and replaces a quote stored twice', async () => {
    await store('EUR', 'PLN', '2026-01-01', '4');
    expect((await alice.json('/api/rates?base=PLN&quote=EUR&date=2026-01-01')).body.rate).toBe('0.25');
    await store('EUR', 'PLN', '2026-01-01', '5');
    expect((await alice.json('/api/rates?base=EUR&quote=PLN&date=2026-01-01')).body.rate).toBe('5');
  });
});

describe('rates from the provider', () => {
  const payload = { base: 'EUR', date: '2026-12-01', rates: { USD: 1.25, PLN: 4.5, XXX: 2 } };
  const fakeFetch = (async () => Response.json(payload)) as typeof fetch;

  it('stores known currencies only, is idempotent, and derives cross rates through EUR', async () => {
    expect(await refreshRates(env.DB, fakeFetch)).toBe(2);
    expect(await refreshRates(env.DB, fakeFetch)).toBe(2);
    const count = await env.DB.prepare('SELECT COUNT(*) n FROM exchange_rates').first<{ n: number }>();
    expect(count!.n).toBe(2);

    expect((await alice.json('/api/rates?base=EUR&quote=PLN&date=2026-12-01')).body.rate).toBe('4.5');
    expect((await alice.json('/api/rates?base=USD&quote=PLN&date=2026-12-01')).body).toMatchObject({
      rate: '3.6',
      date: '2026-12-01',
    });
    expect((await alice.json('/api/rates?base=PLN&quote=USD&date=2026-12-01')).body.rate).toBe('0.277777777777777778');
    expect((await alice.json('/api/rates?base=USD&quote=GBP&date=2026-12-01')).status).toBe(404);
  });

  it('fails without storing anything when the provider misbehaves', async () => {
    await expect(
      refreshRates(env.DB, (async () => new Response('x', { status: 500 })) as typeof fetch),
    ).rejects.toThrow('500');
    await expect(
      refreshRates(env.DB, (async () => Response.json({ ...payload, base: 'USD' })) as typeof fetch),
    ).rejects.toThrow('unexpected');
    expect((await env.DB.prepare('SELECT COUNT(*) n FROM exchange_rates').first<{ n: number }>())!.n).toBe(0);
  });
});

describe('refAmount from exchange rates', () => {
  const day = '2026-01-10';
  const noRef = (accountId: string, amount: string, time = `${day}T12:00:00.000Z`) => ({
    accountId,
    type: 'expense',
    amount,
    time,
  });
  const setBase = (code: string) => alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: code } });

  beforeEach(async () => {
    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: day, rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: day, rate: '4.5' },
      { baseCode: 'EUR', quoteCode: 'JPY', date: day, rate: '160' },
    ]);
  });

  it('re-expresses existing accounts and transactions when the base currency changes', async () => {
    const account = await createAccount(alice, { initialBalance: '100', creditLimit: '500' });
    const spend = (await alice.json('/api/transactions', { body: noRef(account.id, '10') })).body;
    const b = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    const { transferId } = (
      await alice.json('/api/transfers', {
        body: {
          fromAccountId: account.id,
          toAccountId: b.id,
          fromAmount: '20',
          toAmount: '72',
          time: `${day}T12:00:00.000Z`,
        },
      })
    ).body;

    await setBase('PLN');
    // 1 USD = 4.5 / 1.25 = 3.6 PLN; the revaluation runs in the background.
    await expect.poll(async () => (await alice.json(`/api/accounts/${account.id}`)).body.refCurrentBalance).toBe('252');

    const usd = (await alice.json(`/api/accounts/${account.id}`)).body;
    // Opening 100 -> 360, spending 10 -> 36 and the transfer leg 20 -> 72: 360 - 36 - 72.
    expect([usd.currentBalance, usd.refInitialBalance]).toEqual(['70', '360']);
    // The credit limit follows the new base at the latest rate: 500 USD at 3.6.
    expect([usd.creditLimit, usd.refCreditLimit]).toEqual(['500', '1800']);
    type Row = { id: string; refAmount: string; transferId: string | null };
    const items = (await alice.json<{ items: Row[] }>('/api/transactions')).body.items;
    expect(items.find((t) => t.id === spend.id)?.refAmount).toBe('36');
    expect(items.filter((t) => t.transferId === transferId).map((t) => t.refAmount)).toEqual(['72', '72']);
    // The PLN account's own amounts are untouched; its mirror is the same amount.
    expect((await alice.json(`/api/accounts/${b.id}`)).body.refCurrentBalance).toBe('72');
  });

  it('converts into the base currency at the rate of the day and rounds to its decimals', async () => {
    await setBase('PLN');
    const account = await createAccount(alice);
    const res = await alice.json('/api/transactions', { body: noRef(account.id, '10.01') });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: '10.01', refAmount: '36.04' });
    expect((await alice.json(`/api/accounts/${account.id}`)).body).toMatchObject({
      currentBalance: '89.99',
      refCurrentBalance: expect.any(String),
    });

    await setBase('JPY');
    expect((await alice.json('/api/transactions', { body: noRef(account.id, '1') })).body.refAmount).toBe('128');
  });

  it('converts the opening balance of a foreign-currency account at the latest rate', async () => {
    await setBase('PLN');
    const account = await createAccount(alice, { initialBalance: '100' });
    expect(account).toMatchObject({ refInitialBalance: '360', refCurrentBalance: '360' });
  });

  it('keeps an explicit refAmount and uses 1 for the base currency itself', async () => {
    await setBase('PLN');
    const account = await createAccount(alice);
    expect(
      (await alice.json('/api/transactions', { body: { ...noRef(account.id, '10'), refAmount: '99' } })).body,
    ).toMatchObject({
      refAmount: '99',
    });
    await setBase('USD');
    expect((await alice.json('/api/transactions', { body: noRef(account.id, '7') })).body.refAmount).toBe('7');
  });

  it('mirrors the amount while no base currency is set', async () => {
    const account = await createAccount(alice);
    expect((await alice.json('/api/transactions', { body: noRef(account.id, '10') })).body.refAmount).toBe('10');
  });

  it('answers 422 without a rate, and changes nothing', async () => {
    const account = await createAccount(alice);
    await setBase('PLN');
    expect(
      (await alice.json('/api/transactions', { body: noRef(account.id, '10', '2025-01-01T00:00:00.000Z') })).status,
    ).toBe(422);
    expect((await alice.json(`/api/accounts/${account.id}`)).body.currentBalance).toBe('100');
  });

  it('recomputes on edit when the amount or day changes, not for other fields', async () => {
    await setBase('PLN');
    const account = await createAccount(alice);
    const tx = (await alice.json('/api/transactions', { body: noRef(account.id, '10') })).body;
    expect(tx.refAmount).toBe('36');

    const edited = await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { amount: '20' } });
    expect(edited.body).toMatchObject({ amount: '20', refAmount: '72' });
    expect(
      (await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { note: 'x' } })).body.refAmount,
    ).toBe('72');
    expect(
      (await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { amount: '1', refAmount: '5' } })).body
        .refAmount,
    ).toBe('5');
  });

  it('values a transfer by the amount that leaves the source account', async () => {
    await setBase('PLN');
    const from = await createAccount(alice);
    const to = await createAccount(alice, { currencyCode: 'EUR' });
    const res = await alice.json('/api/transfers', {
      body: {
        fromAccountId: from.id,
        toAccountId: to.id,
        fromAmount: '10',
        toAmount: '8',
        time: `${day}T12:00:00.000Z`,
      },
    });
    expect(res.status).toBe(201);
    const { items } = (await alice.json('/api/transactions')).body;
    expect(items.map((i: { refAmount: string }) => i.refAmount)).toEqual(['36', '36']);
  });
});

describe('bulk operations on transactions', () => {
  const setup = async () => {
    const account = await createAccount(alice);
    const ids: string[] = [];
    for (const amount of ['10', '20', '30']) {
      ids.push((await alice.json('/api/transactions', { body: expense(account.id, amount) })).body.id);
    }
    return { account, ids };
  };
  const balance = async (accountId: string) => (await alice.json(`/api/accounts/${accountId}`)).body.currentBalance;
  const listed = async (query = '') =>
    (
      await alice.json<{ items: { id: string; categoryId: string | null; note: string | null }[] }>(
        `/api/transactions${query}`,
      )
    ).body.items;

  it('sets a category and a note on many rows and reports what it skipped', async () => {
    const { ids } = await setup();
    const category = (await alice.json<{ id: string }[]>('/api/categories')).body[0]!;
    const res = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [ids[0], ids[1], 'missing'], categoryId: category.id, note: 'batch' },
    });
    expect(res.body).toEqual({ processed: 2, skipped: ['missing'] });
    const rows = await listed();
    expect(rows.filter((r) => r.categoryId === category.id && r.note === 'batch')).toHaveLength(2);

    await alice.json('/api/transactions/bulk-update', { body: { ids, categoryId: null } });
    expect((await listed()).every((r) => r.categoryId === null)).toBe(true);
  });

  it('skips transfer legs, so the note stays the same on both legs', async () => {
    const { account, ids } = await setup();
    const savings = await createAccount(alice, { name: 'Savings' });
    const created = await alice.json('/api/transfers', {
      body: {
        fromAccountId: account.id,
        toAccountId: savings.id,
        fromAmount: '5',
        toAmount: '5',
        refAmount: '5',
        time: '2026-01-10T12:00:00.000Z',
        note: 'rent',
      },
    });
    expect(created.status).toBe(201);
    const legIds = (await listed()).filter((r) => r.note === 'rent').map((r) => r.id);
    expect(legIds).toHaveLength(2);

    const res = await alice.json('/api/transactions/bulk-update', {
      body: { ids: [ids[0], ...legIds], note: 'batch', excludeFromStats: true },
    });
    expect(res.body).toEqual({ processed: 1, skipped: legIds });
    const rows = await listed();
    expect(rows.filter((r) => legIds.includes(r.id)).map((r) => r.note)).toEqual(['rent', 'rent']);
    expect(rows.find((r) => r.id === ids[0])?.note).toBe('batch');
  });

  it('validates the body and never touches another user or a foreign category', async () => {
    const { ids } = await setup();
    const bobsCategory = (await bob.json<{ id: string }[]>('/api/categories')).body[0]!;
    expect((await alice.json('/api/transactions/bulk-update', { body: { ids } })).status).toBe(422);
    expect((await alice.json('/api/transactions/bulk-update', { body: { ids: [], note: 'x' } })).status).toBe(422);
    expect(
      (await alice.json('/api/transactions/bulk-update', { body: { ids, categoryId: bobsCategory.id } })).status,
    ).toBe(404);
    const bobs = await bob.json('/api/transactions/bulk-update', { body: { ids, note: 'hijack' } });
    expect(bobs.body).toEqual({ processed: 0, skipped: ids });
    expect((await listed()).every((r) => r.note === null)).toBe(true);
  });

  it('trashes, restores and permanently deletes many rows, moving balances only for trash and restore', async () => {
    const { account, ids } = await setup();
    expect(await balance(account.id)).toBe('40');

    expect((await alice.json('/api/transactions/bulk-trash', { body: { ids: [ids[0], ids[1]] } })).body).toEqual({
      processed: 2,
      skipped: [],
    });
    expect(await balance(account.id)).toBe('70');
    expect(await listed()).toHaveLength(1);

    // Only trashed rows can be deleted for good.
    const deleted = await alice.json('/api/transactions/bulk-delete', { body: { ids: [ids[0], ids[2]] } });
    expect(deleted.body).toEqual({ processed: 1, skipped: [ids[2]] });
    expect(await balance(account.id)).toBe('70');

    const restored = await alice.json('/api/transactions/bulk-restore', { body: { ids: [ids[0], ids[1]] } });
    expect(restored.body).toEqual({ processed: 1, skipped: [ids[0]] });
    expect(await balance(account.id)).toBe('50');
    expect((await bob.json('/api/transactions/bulk-trash', { body: { ids } })).body.processed).toBe(0);
  });

  it('purges expired trash for every user through their ledger writer', async () => {
    const { account, ids } = await setup();
    await alice.json('/api/transactions/bulk-trash', { body: { ids: [ids[0], ids[1]] } });
    await env.DB.prepare('UPDATE transactions SET deleted_at = ? WHERE id = ?')
      .bind(Date.now() - 31 * 24 * 60 * 60 * 1000, ids[0])
      .run();

    expect(await purgeExpiredTrash(env)).toBe(1);
    expect(await purgeExpiredTrash(env)).toBe(0);
    const trash = (await alice.json<{ items: { id: string }[] }>('/api/transactions?trashed=true')).body.items;
    expect(trash.map((t) => t.id)).toEqual([ids[1]]);
    expect(await balance(account.id)).toBe('70');
  });
});

describe('transaction filters', () => {
  const ids = async (query: string) =>
    (await alice.json<{ items: { note: string | null }[] }>(`/api/transactions${query}`)).body.items.map((t) => t.note);

  const setup = async () => {
    const account = await createAccount(alice);
    const categories = (await alice.json<{ id: string; name: string; parentId: string | null }[]>('/api/categories'))
      .body;
    const food = categories.find((c) => c.name === 'Food & drinks')!;
    const groceries = categories.find((c) => c.parentId === food.id)!;
    const add = (note: string, amount: string, time: string, extra: Record<string, unknown> = {}) =>
      alice.json('/api/transactions', { body: { ...expense(account.id, amount, time), note, ...extra } });
    await add('bread 100%', '5', '2026-01-05T10:00:00.000Z', { categoryId: groceries.id });
    await add('lunch', '12.50', '2026-01-10T10:00:00.000Z', { categoryId: food.id });
    await add('bus', '3', '2026-02-01T10:00:00.000Z');
    await add('salary', '1000', '2026-02-02T10:00:00.000Z', { type: 'income' });
    await add('planned rent', '300', '2026-03-01T10:00:00.000Z', { isPlanned: true });
    return { account, food, groceries };
  };

  it('filters by time range, type and planned flag', async () => {
    await setup();
    expect(await ids('?from=2026-01-10T00:00:00.000Z&to=2026-02-01T23:59:59.999Z')).toEqual(['bus', 'lunch']);
    expect(await ids('?type=income')).toEqual(['salary']);
    expect(await ids('?isPlanned=true')).toEqual(['planned rent']);
    expect((await ids('?isPlanned=false')).length).toBe(4);
  });

  it('matches a category together with its subcategories', async () => {
    const { food, groceries } = await setup();
    expect(await ids(`?categoryId=${food.id}`)).toEqual(['lunch', 'bread 100%']);
    expect(await ids(`?categoryId=${groceries.id}`)).toEqual(['bread 100%']);
  });

  it('compares amounts numerically and searches notes literally', async () => {
    await setup();
    expect(await ids('?minAmount=5&maxAmount=12.5&type=expense')).toEqual(['lunch', 'bread 100%']);
    expect(await ids('?minAmount=100')).toEqual(['planned rent', 'salary']);
    expect(await ids('?q=LUNCH')).toEqual(['lunch']);
    expect(await ids('?q=100%25')).toEqual(['bread 100%']);
    expect(await ids('?q=%25')).toEqual(['bread 100%']);
  });

  it('rejects malformed filters', async () => {
    expect((await alice.json('/api/transactions?from=yesterday')).status).toBe(422);
    expect((await alice.json('/api/transactions?minAmount=abc')).status).toBe(422);
  });

  it('keeps paging with filters', async () => {
    await setup();
    const first = await alice.json<{ items: unknown[]; nextCursor: string }>(
      '/api/transactions?type=expense&isPlanned=false&limit=2',
    );
    expect(first.body.items).toHaveLength(2);
    const second = await alice.json<{ items: unknown[]; nextCursor: string | null }>(
      `/api/transactions?type=expense&isPlanned=false&limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`,
    );
    expect(second.body.items).toHaveLength(1);
    expect(second.body.nextCursor).toBeNull();
  });
});

describe('transaction list summary', () => {
  type Summary = { count: number; income: string; expense: string; net: string; transfers: string };
  const summary = async (query = '') => (await alice.json<Summary>(`/api/transactions/summary${query}`)).body;

  it('sums every row the list matches, over all pages, with planned and excluded rows counted', async () => {
    const account = await createAccount(alice);
    const add = (amount: string, extra: Record<string, unknown> = {}, time = '2026-01-10T12:00:00.000Z') =>
      alice.json('/api/transactions', { body: { ...expense(account.id, amount, time), ...extra } });
    await add('0.1');
    await add('0.2', {}, '2026-01-11T12:00:00.000Z');
    await add('1000', { type: 'income' }, '2026-01-12T12:00:00.000Z');
    await add('300', { isPlanned: true }, '2026-03-01T12:00:00.000Z');
    await add('5', { excludeFromStats: true }, '2026-01-13T12:00:00.000Z');

    const all = await summary();
    expect(all).toEqual({ count: 5, income: '1000', expense: '305.3', net: '694.7', transfers: '0' });

    // The same rows, read page by page.
    const first = (await alice.json<{ items: unknown[]; nextCursor: string }>('/api/transactions?limit=2')).body;
    const second = (
      await alice.json<{ items: unknown[]; nextCursor: string | null }>(
        `/api/transactions?limit=10&cursor=${encodeURIComponent(first.nextCursor)}`,
      )
    ).body;
    expect(first.items.length + second.items.length).toBe(all.count);
  });

  it('counts rows of an account excluded from statistics', async () => {
    const hidden = await createAccount(alice, { name: 'Hidden', excludeFromStats: true });
    await alice.json('/api/transactions', { body: expense(hidden.id, '7') });
    expect(await summary()).toMatchObject({ count: 1, expense: '7' });
  });

  it('applies the list filters', async () => {
    const account = await createAccount(alice);
    const other = await createAccount(alice, { name: 'Other' });
    const add = (accountId: string, amount: string, time: string, extra: Record<string, unknown> = {}) =>
      alice.json('/api/transactions', { body: { ...expense(accountId, amount, time), ...extra } });
    await add(account.id, '5', '2026-01-05T10:00:00.000Z', { note: 'bread' });
    await add(account.id, '12.50', '2026-01-10T10:00:00.000Z', { note: 'lunch' });
    await add(other.id, '3', '2026-02-01T10:00:00.000Z', { note: 'bus' });
    await add(account.id, '1000', '2026-02-02T10:00:00.000Z', { type: 'income', note: 'salary' });

    expect(await summary(`?accountId=${other.id}`)).toMatchObject({ count: 1, expense: '3', income: '0' });
    expect(await summary('?type=income')).toMatchObject({ count: 1, income: '1000', expense: '0' });
    expect(await summary('?from=2026-01-10T00:00:00.000Z&to=2026-02-01T23:59:59.999Z')).toMatchObject({
      count: 2,
      expense: '15.5',
    });
    expect(await summary('?q=LUNCH')).toMatchObject({ count: 1, expense: '12.5' });
    expect(await summary('?minAmount=5&maxAmount=12.5&type=expense')).toMatchObject({ count: 2, expense: '17.5' });
  });

  it('ignores a cursor and a limit', async () => {
    const account = await createAccount(alice);
    for (const amount of ['1', '2', '3']) await alice.json('/api/transactions', { body: expense(account.id, amount) });
    expect(await summary('?limit=1&cursor=0:zzz')).toMatchObject({ count: 3, expense: '6' });
  });

  it('counts a transfer once, as a transfer, never as income or expense', async () => {
    const from = await createAccount(alice);
    const to = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    await alice.json('/api/transfers', {
      body: {
        fromAccountId: from.id,
        toAccountId: to.id,
        fromAmount: '25',
        toAmount: '25',
        refAmount: '25',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    await alice.json('/api/transactions', { body: expense(from.id, '4') });

    expect(await summary()).toEqual({ count: 2, income: '0', expense: '4', net: '-4', transfers: '25' });
    // One account sees one leg of it.
    expect(await summary(`?accountId=${to.id}`)).toEqual({
      count: 1,
      income: '0',
      expense: '0',
      net: '0',
      transfers: '25',
    });
  });

  it('counts only the share of a split transaction that is in the filtered category', async () => {
    const account = await createAccount(alice);
    const food = (await alice.json('/api/categories', { body: { name: 'Food', color: '#ff0000' } })).body;
    const home = (await alice.json('/api/categories', { body: { name: 'Home', color: '#00ff00' } })).body;
    const tx = (
      await alice.json('/api/transactions', {
        body: { ...expense(account.id, '100'), refAmount: '50' },
      })
    ).body;
    await alice.json(`/api/transactions/${tx.id}/splits`, {
      method: 'PUT',
      body: {
        splits: [
          { categoryId: food.id, amount: '60' },
          { categoryId: home.id, amount: '40' },
        ],
      },
    });

    expect(await summary()).toMatchObject({ count: 1, expense: '50' });
    expect(await summary(`?categoryId=${food.id}`)).toMatchObject({ count: 1, expense: '30', net: '-30' });
    expect(await summary(`?categoryId=${home.id}`)).toMatchObject({ count: 1, expense: '20' });
  });

  it('has no totals for the trash', async () => {
    const account = await createAccount(alice);
    await alice.json('/api/transactions', { body: expense(account.id, '1') });
    expect((await alice.json('/api/transactions/summary?trashed=true')).status).toBe(422);
  });

  it("sums only the signed-in user's rows and rejects malformed filters", async () => {
    const theirs = await createAccount(bob);
    await bob.json('/api/transactions', { body: expense(theirs.id, '9') });
    expect(await summary()).toEqual({ count: 0, income: '0', expense: '0', net: '0', transfers: '0' });
    expect((await alice.json('/api/transactions/summary?from=yesterday')).status).toBe(422);
  });
});

describe('account balance adjustment and deletion', () => {
  const balance = async (id: string) => (await alice.json(`/api/accounts/${id}`)).body.currentBalance;

  it('adjusts the balance with an income or expense transaction and does nothing when it already matches', async () => {
    const account = await createAccount(alice);
    const up = await alice.json(`/api/accounts/${account.id}/adjust-balance`, { body: { balance: '130.25' } });
    expect(up.status).toBe(201);
    expect(await balance(account.id)).toBe('130.25');

    const down = await alice.json(`/api/accounts/${account.id}/adjust-balance`, {
      body: { balance: '100', note: 'Recount' },
    });
    expect(down.status).toBe(201);
    expect(await balance(account.id)).toBe('100');

    const same = await alice.json(`/api/accounts/${account.id}/adjust-balance`, { body: { balance: '100' } });
    expect(same.body).toEqual({ adjusted: false });

    const items = (await alice.json<{ items: { type: string; amount: string; note: string }[] }>('/api/transactions'))
      .body.items;
    expect(items.map((t) => [t.type, t.amount, t.note])).toEqual([
      ['expense', '30.25', 'Recount'],
      ['income', '30.25', 'Balance adjustment'],
    ]);
  });

  it('refuses a stale adjustment and another user’s account', async () => {
    const account = await createAccount(alice);
    await alice.json('/api/transactions', { body: expense(account.id, '10') });
    const stale = await alice.json(`/api/accounts/${account.id}/adjust-balance`, {
      body: { balance: '50', expectedBalance: '100' },
    });
    expect(stale.status).toBe(409);
    expect(await balance(account.id)).toBe('90');
    expect((await bob.json(`/api/accounts/${account.id}/adjust-balance`, { body: { balance: '1' } })).status).toBe(404);
  });

  it('deletes an empty account, and refuses one that has transactions, trashed ones included', async () => {
    const empty = await createAccount(alice, { name: 'Empty' });
    expect((await alice.json(`/api/accounts/${empty.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json(`/api/accounts/${empty.id}`)).status).toBe(404);

    const used = await createAccount(alice, { name: 'Used' });
    const tx = (await alice.json('/api/transactions', { body: expense(used.id, '10') })).body;
    await alice.json(`/api/transactions/${tx.id}/trash`, { method: 'POST' });
    const refused = await alice.json(`/api/accounts/${used.id}`, { method: 'DELETE' });
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'account_has_transactions', count: 1 });

    expect((await bob.json(`/api/accounts/${used.id}`, { method: 'DELETE' })).status).toBe(404);
  });
});

describe('trashing transfers', () => {
  it('moves both legs and both balances together, and lists the legs with their transfer id', async () => {
    const a = await createAccount(alice, { initialBalance: '100' });
    const b = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const { transferId } = (
      await alice.json('/api/transfers', {
        body: {
          fromAccountId: a.id,
          toAccountId: b.id,
          fromAmount: '25',
          toAmount: '25',
          time: '2026-01-10T12:00:00.000Z',
        },
      })
    ).body;
    const balances = async () => [
      (await alice.json(`/api/accounts/${a.id}`)).body.currentBalance,
      (await alice.json(`/api/accounts/${b.id}`)).body.currentBalance,
    ];

    const listed = (await alice.json<{ items: { transferId: string | null }[] }>('/api/transactions')).body.items;
    expect(listed.map((t) => t.transferId)).toEqual([transferId, transferId]);

    expect((await alice.json(`/api/transfers/${transferId}/trash`, { method: 'POST' })).status).toBe(204);
    expect(await balances()).toEqual(['100', '0']);
    expect((await alice.json<{ items: unknown[] }>('/api/transactions')).body.items).toHaveLength(0);
    expect((await alice.json<{ items: unknown[] }>('/api/transactions?trashed=true')).body.items).toHaveLength(2);

    expect((await alice.json(`/api/transfers/${transferId}/restore`, { method: 'POST' })).status).toBe(204);
    expect(await balances()).toEqual(['75', '25']);
  });

  it('lists each leg with the currency of the other leg, also when filtered by account or trashed', async () => {
    const usd = await createAccount(alice, { initialBalance: '100' });
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' });
    const { transferId } = (
      await alice.json('/api/transfers', {
        body: {
          fromAccountId: usd.id,
          toAccountId: eur.id,
          fromAmount: '10',
          toAmount: '9',
          refAmount: '10',
          time: '2026-01-10T12:00:00.000Z',
        },
      })
    ).body;
    expect((await alice.json('/api/transactions', { body: expense(usd.id, '3') })).status).toBe(201);
    type Row = { accountId: string; currencyCode: string; transferId: string | null; transferCurrencyCode: unknown };
    const list = async (query: string) => (await alice.json<{ items: Row[] }>(`/api/transactions${query}`)).body.items;

    const sent = await list(`?accountId=${usd.id}`);
    expect(sent.map((row) => [row.transferId, row.transferCurrencyCode])).toEqual(
      expect.arrayContaining([
        [transferId, 'EUR'],
        [null, null],
      ]),
    );
    expect(sent).toHaveLength(2);
    expect((await list(`?accountId=${eur.id}`)).map((row) => row.transferCurrencyCode)).toEqual(['USD']);

    expect((await alice.json(`/api/transfers/${transferId}/trash`, { method: 'POST' })).status).toBe(204);
    const trashed = await list('?trashed=true');
    expect(trashed.map((row) => [row.currencyCode, row.transferCurrencyCode]).sort()).toEqual([
      ['EUR', 'USD'],
      ['USD', 'EUR'],
    ]);
  });

  it('answers 404 for an unknown transfer or another user’s transfer', async () => {
    const a = await createAccount(alice, { initialBalance: '100' });
    const b = await createAccount(alice, { name: 'Savings' });
    const { transferId } = (
      await alice.json('/api/transfers', {
        body: {
          fromAccountId: a.id,
          toAccountId: b.id,
          fromAmount: '5',
          toAmount: '5',
          time: '2026-01-10T12:00:00.000Z',
        },
      })
    ).body;
    expect((await alice.json('/api/transfers/missing/trash', { method: 'POST' })).status).toBe(404);
    expect((await bob.json(`/api/transfers/${transferId}/trash`, { method: 'POST' })).status).toBe(404);
  });
});

describe('editing transfers', () => {
  const day = '2026-01-10';
  const at = `${day}T12:00:00.000Z`;
  const setBase = (code: string) => alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: code } });
  const balance = async (id: string) => (await alice.json(`/api/accounts/${id}`)).body.currentBalance;
  const send = async (from: { id: string }, to: { id: string }, fromAmount: string, toAmount = fromAmount) => {
    const res = await alice.json('/api/transfers', {
      body: { fromAccountId: from.id, toAccountId: to.id, fromAmount, toAmount, time: at, note: 'rent' },
    });
    expect(res.status).toBe(201);
    return res.body.transferId as string;
  };
  const patch = (transferId: string, body: Record<string, unknown>, client: Client = alice) =>
    client.json(`/api/transfers/${transferId}`, { method: 'PATCH', body });
  type Leg = { id: string; accountId: string; currencyCode: string; type: string; amount: string; refAmount: string };
  const legs = async (transferId: string) => {
    const query = '/api/transactions?trashed=false';
    const items = (await alice.json<{ items: (Leg & { transferId: string })[] }>(query)).body.items;
    const pair = items.filter((t) => t.transferId === transferId);
    return { expense: pair.find((t) => t.type === 'expense')!, income: pair.find((t) => t.type === 'income')! };
  };

  beforeEach(async () => {
    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: day, rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: day, rate: '4.5' },
      { baseCode: 'EUR', quoteCode: 'JPY', date: day, rate: '160' },
      { baseCode: 'EUR', quoteCode: 'UAH', date: day, rate: '45' },
    ]);
  });

  it('answers the whole transfer after an edit', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');
    const { expense, income } = await legs(transferId);

    const res = await patch(transferId, { fromAmount: '45', note: 'savings' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      transferId,
      fromTransactionId: expense.id,
      toTransactionId: income.id,
      fromAccountId: wallet.id,
      toAccountId: savings.id,
      fromCurrencyCode: 'USD',
      toCurrencyCode: 'USD',
      fromAmount: '45',
      toAmount: '45',
      refAmount: '45',
      time: at,
      note: 'savings',
      trashed: false,
    });
    expect(await balance(wallet.id)).toBe('55');
    expect(await balance(savings.id)).toBe('45');
  });

  it('moves the target to another account in another currency (upstream 92)', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const zloty = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');

    const res = await patch(transferId, { toAccountId: zloty.id, fromAmount: '30', toAmount: '108' });
    expect(res.status).toBe(200);
    expect([await balance(wallet.id), await balance(savings.id), await balance(zloty.id)]).toEqual(['70', '0', '108']);
    expect((await legs(transferId)).income).toMatchObject({ accountId: zloty.id, currencyCode: 'PLN', amount: '108' });
  });

  it('keeps the source-leg ref when the target moves to the base currency (diverges from upstream 192)', async () => {
    await setBase('USD');
    const euro = await createAccount(alice, { currencyCode: 'EUR', initialBalance: '100' });
    const hryvnia = await createAccount(alice, { name: 'Hryvnia', currencyCode: 'UAH', initialBalance: '0' });
    const dollar = await createAccount(alice, { name: 'Dollar', currencyCode: 'USD', initialBalance: '0' });
    const transferId = await send(euro, hryvnia, '10', '450');
    expect((await legs(transferId)).expense.refAmount).toBe('12.5');

    const res = await patch(transferId, { toAccountId: dollar.id, fromAmount: '10', toAmount: '13' });
    expect(res.status).toBe(200);
    // Upstream takes the USD leg's own amount (13). Here the ref stays the source amount at the day's rate.
    expect(res.body).toMatchObject({ toCurrencyCode: 'USD', toAmount: '13', refAmount: '12.5' });
    const { expense, income } = await legs(transferId);
    expect([expense.refAmount, income.refAmount]).toEqual(['12.5', '12.5']);
  });

  it('prices a source moved to the base currency at its own amount (upstream 226)', async () => {
    await setBase('USD');
    const hryvnia = await createAccount(alice, { name: 'Hryvnia', currencyCode: 'UAH', initialBalance: '1000' });
    const euro = await createAccount(alice, { currencyCode: 'EUR', initialBalance: '0' });
    const dollar = await createAccount(alice, { name: 'Dollar', currencyCode: 'USD', initialBalance: '100' });
    const transferId = await send(hryvnia, euro, '450', '10');

    const res = await patch(transferId, { fromAccountId: dollar.id, fromAmount: '13', toAmount: '10' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ fromCurrencyCode: 'USD', fromAmount: '13', refAmount: '13' });
    expect([await balance(hryvnia.id), await balance(dollar.id), await balance(euro.id)]).toEqual(['1000', '87', '10']);
  });

  it('mirrors one amount onto both legs in one currency (upstream 268/269)', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');

    expect((await patch(transferId, { fromAmount: '40' })).status).toBe(200);
    const { expense, income } = await legs(transferId);
    expect([expense.amount, income.amount]).toEqual(['40', '40']);
    expect(expense.refAmount).toBe(income.refAmount);
  });

  it('needs both amounts across currencies and changes nothing without them (upstream 304)', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const zloty = await createAccount(alice, { name: 'Zloty', currencyCode: 'PLN', initialBalance: '0' });
    const transferId = await send(wallet, zloty, '30', '108');
    const before = await legs(transferId);

    const res = await patch(transferId, { fromAmount: '40' });
    expect(res.status).toBe(422);
    expect(res.body.message).toContain('fromAmount and toAmount are both needed');
    expect(await legs(transferId)).toEqual(before);
    expect([await balance(wallet.id), await balance(zloty.id)]).toEqual(['70', '108']);
  });

  it('accepts both amounts across currencies and prices the source again (upstream 339)', async () => {
    await setBase('PLN');
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const euro = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' });
    const transferId = await send(wallet, euro, '10', '8');
    expect((await legs(transferId)).expense.refAmount).toBe('36');

    const res = await patch(transferId, { fromAmount: '20', toAmount: '16' });
    expect(res.status).toBe(200);
    const { expense, income } = await legs(transferId);
    expect([expense.refAmount, income.refAmount]).toEqual(['72', '72']);
    expect([await balance(wallet.id), await balance(euro.id)]).toEqual(['80', '16']);
  });

  it('keeps the expense and income roles when the edit starts from the income leg (upstream 1291/1378)', async () => {
    await setBase('PLN');
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const euro = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' });
    const transferId = await send(wallet, euro, '10', '8');
    const before = await legs(transferId);
    const incomeRow = (
      await alice.json<{ items: { id: string; transferId: string }[] }>('/api/transactions')
    ).body.items.find((t) => t.id === before.income.id)!;

    // Upstream's path, an update addressed to the income leg itself, is refused: a leg changes only with its transfer.
    const byLeg = await alice.json(`/api/transactions/${incomeRow.id}`, {
      method: 'PATCH',
      body: { note: 'edited from income leg' },
    });
    expect(byLeg.status).toBe(422);
    expect(byLeg.body.message).toContain('transfer legs must be changed through their transfer');
    expect(await legs(transferId)).toEqual(before);

    // The UI's path from the income row: read the transfer, then save the form untouched apart from the note.
    const dto = (await alice.json<TransferDto>(`/api/transfers/${incomeRow.transferId}`)).body;
    expect(dto).toMatchObject({
      fromTransactionId: before.expense.id,
      toTransactionId: before.income.id,
      fromAccountId: wallet.id,
      toAccountId: euro.id,
    });
    const res = await patch(incomeRow.transferId, {
      fromAccountId: dto.fromAccountId,
      toAccountId: dto.toAccountId,
      fromAmount: dto.fromAmount,
      toAmount: dto.toAmount,
      note: 'edited from income leg',
    });
    expect(res.status).toBe(200);
    const after = await legs(transferId);
    // Only the note and the update time change; every other column of both legs is as before.
    const { updatedAt: _e, ...expenseBefore } = before.expense as typeof before.expense & { updatedAt: string };
    const { updatedAt: _i, ...incomeBefore } = before.income as typeof before.income & { updatedAt: string };
    expect(after.expense).toMatchObject({ ...expenseBefore, note: 'edited from income leg' });
    expect(after.income).toMatchObject({ ...incomeBefore, note: 'edited from income leg' });
    expect(after.expense).toMatchObject({ accountId: wallet.id, type: 'expense', amount: '10', refAmount: '36' });
    expect(after.income).toMatchObject({ accountId: euro.id, type: 'income', amount: '8', refAmount: '36' });
    expect([await balance(wallet.id), await balance(euro.id)]).toEqual(['90', '8']);
  });

  it('keeps the amount, rounded half-up, when the target moves to JPY without amounts', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const yen = await createAccount(alice, { name: 'Yen', currencyCode: 'JPY', initialBalance: '0' });
    const transferId = await send(wallet, savings, '10.5');

    const res = await patch(transferId, { toAccountId: yen.id });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ fromAmount: '10.5', toAmount: '11', toCurrencyCode: 'JPY' });
    expect(await balance(yen.id)).toBe('11');
  });

  it('answers 422 for an empty body, the same account twice, a trashed transfer or a missing rate', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');

    expect((await patch(transferId, {})).status).toBe(422);
    expect((await patch(transferId, { fromAccountId: wallet.id, toAccountId: wallet.id })).status).toBe(422);
    const sameAsSource = await patch(transferId, { toAccountId: wallet.id });
    expect(sameAsSource.status).toBe(422);
    expect(sameAsSource.body.message).toBe('a transfer needs two different accounts');

    await setBase('PLN');
    const noRate = await patch(transferId, { time: '2025-01-01T12:00:00.000Z' });
    expect(noRate.status).toBe(422);
    expect(noRate.body.message).toContain('send refAmount');

    await alice.json(`/api/transfers/${transferId}/trash`, { method: 'POST' });
    const trashed = await patch(transferId, { note: 'x' });
    expect(trashed.status).toBe(422);
    expect(trashed.body.message).toContain('restore it first');
    expect([await balance(wallet.id), await balance(savings.id)]).toEqual(['100', '0']);
  });

  it("answers 404 for another user's transfer, an unknown one and another user's account", async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const bobs = await createAccount(bob);
    const transferId = await send(wallet, savings, '30');

    expect((await patch(transferId, { note: 'x' }, bob)).status).toBe(404);
    expect((await patch('missing', { note: 'x' })).status).toBe(404);
    expect((await patch(transferId, { toAccountId: bobs.id })).status).toBe(404);
    expect(await balance(savings.id)).toBe('30');
  });

  it('reads a transfer, also from the trash', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');

    const live = await alice.json(`/api/transfers/${transferId}`);
    expect(live.status).toBe(200);
    expect(live.body).toMatchObject({
      fromAccountId: wallet.id,
      toAccountId: savings.id,
      note: 'rent',
      trashed: false,
    });
    await alice.json(`/api/transfers/${transferId}/trash`, { method: 'POST' });
    expect((await alice.json(`/api/transfers/${transferId}`)).body.trashed).toBe(true);
    expect((await bob.json(`/api/transfers/${transferId}`)).status).toBe(404);
    expect((await alice.json('/api/transfers/missing')).status).toBe(404);
  });

  it("keeps users apart: no edit into another user's accounts or of another user's transfer", async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const bobWallet = await createAccount(bob, { initialBalance: '100' });
    const bobSavings = await createAccount(bob, { name: 'Savings', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');
    const bobsTransfer = (
      await bob.json('/api/transfers', {
        body: { fromAccountId: bobWallet.id, toAccountId: bobSavings.id, fromAmount: '5', toAmount: '5', time: at },
      })
    ).body.transferId as string;
    const before = await legs(transferId);

    // Bob points Alice's transfer at his own accounts.
    const hijack = await patch(transferId, { fromAccountId: bobWallet.id, toAccountId: bobSavings.id }, bob);
    expect(hijack.status).toBe(404);
    expect(hijack.body).not.toHaveProperty('fromAccountId');
    // Bob moves a leg of his own transfer into Alice's account.
    for (const body of [{ toAccountId: savings.id }, { fromAccountId: wallet.id }]) {
      expect((await patch(bobsTransfer, { ...body, fromAmount: '5' }, bob)).status).toBe(404);
    }
    // Bob cannot delete Alice's live transfer either, and the answer does not tell it apart from a missing one.
    const remove = await bob.json(`/api/transfers/${transferId}`, { method: 'DELETE' });
    expect(remove.status).toBe(404);

    expect(await legs(transferId)).toEqual(before);
    expect([await balance(wallet.id), await balance(savings.id)]).toEqual(['70', '30']);
    const bobBalance = async (id: string) => (await bob.json(`/api/accounts/${id}`)).body.currentBalance;
    expect([await bobBalance(bobWallet.id), await bobBalance(bobSavings.id)]).toEqual(['95', '5']);
  });

  it('edits a transfer whose accounts are archived or excluded from statistics', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const old = await createAccount(alice, { name: 'Old', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');
    await alice.json(`/api/accounts/${wallet.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    await alice.json(`/api/accounts/${savings.id}`, { method: 'PATCH', body: { status: 'archived' } });
    await alice.json(`/api/accounts/${old.id}`, { method: 'PATCH', body: { status: 'archived' } });

    const res = await patch(transferId, { fromAmount: '45' });
    expect(res.status).toBe(200);
    expect([await balance(wallet.id), await balance(savings.id)]).toEqual(['55', '45']);

    const moved = await patch(transferId, { toAccountId: old.id });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ toAccountId: old.id, toAmount: '45' });
    expect([await balance(wallet.id), await balance(savings.id), await balance(old.id)]).toEqual(['55', '0', '45']);
    const account = (await alice.json(`/api/accounts/${old.id}`)).body;
    expect(account).toMatchObject({ status: 'archived' });
  });

  it('answers 422 and writes nothing when the new source currency has no rate, and takes a sent refAmount', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const pound = await createAccount(alice, { name: 'Pound', currencyCode: 'GBP', initialBalance: '100' });
    const transferId = await send(wallet, savings, '30');
    await setBase('PLN');
    // The revaluation runs in the background (30 USD at 3.6 PLN); the legs are compared only after it is done.
    await expect.poll(async () => (await legs(transferId)).expense.refAmount).toBe('108');
    const before = await legs(transferId);

    const noRate = await patch(transferId, { fromAccountId: pound.id, fromAmount: '25', toAmount: '30' });
    expect(noRate.status).toBe(422);
    expect(noRate.body.message).toBe(`no exchange rate GBP/PLN on or before ${day}; send refAmount`);
    expect(await legs(transferId)).toEqual(before);
    expect([await balance(wallet.id), await balance(savings.id), await balance(pound.id)]).toEqual(['70', '30', '100']);

    const priced = await patch(transferId, {
      fromAccountId: pound.id,
      fromAmount: '25',
      toAmount: '30',
      refAmount: '130.5',
    });
    expect(priced.status).toBe(200);
    expect(priced.body).toMatchObject({
      fromCurrencyCode: 'GBP',
      fromAmount: '25',
      toAmount: '30',
      refAmount: '130.5',
    });
    expect([await balance(wallet.id), await balance(savings.id), await balance(pound.id)]).toEqual(['100', '30', '75']);
  });

  it('moves the balance history of both accounts when the date moves to another month', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    await alice.json('/api/transactions', { body: expense(wallet.id, '10', '2026-01-05T12:00:00.000Z') });
    await alice.json('/api/transactions', { body: expense(savings.id, '5', '2026-02-20T12:00:00.000Z') });
    const transferId = await send(wallet, savings, '30');
    const history = async (accountId: string) =>
      (
        await env.DB.prepare('SELECT date, amount FROM balances WHERE account_id = ? ORDER BY date')
          .bind(accountId)
          .all<{ date: string; amount: string }>()
      ).results;

    const res = await patch(transferId, { time: '2026-02-10T09:30:00.000Z' });
    expect(res.status).toBe(200);
    expect(res.body.time).toBe('2026-02-10T09:30:00.000Z');
    expect(await history(wallet.id)).toEqual([
      { date: '2026-01-05', amount: '90' },
      { date: '2026-02-10', amount: '60' },
    ]);
    expect(await history(savings.id)).toEqual([
      { date: '2026-02-10', amount: '30' },
      { date: '2026-02-20', amount: '25' },
    ]);
    expect([await balance(wallet.id), await balance(savings.id)]).toEqual(['60', '25']);
  });

  it('refuses zero, negative, malformed and over-long amounts and changes nothing', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');
    const before = await legs(transferId);

    for (const body of [
      { fromAmount: '0' },
      { fromAmount: '0.00' },
      { toAmount: '0' },
      { fromAmount: '-5' },
      { fromAmount: '1e3' },
      { fromAmount: 45 },
      { fromAmount: '1.1234567890123456789' },
      { fromAmount: '1234567890123456789' },
      { fromAmount: '40', refAmount: '0' },
      { fromAmount: '40', toAmount: '41' },
      { time: 'yesterday' },
      { note: 'x'.repeat(2049) },
    ]) {
      const res = await patch(transferId, body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(422);
    }
    expect(await legs(transferId)).toEqual(before);
    expect([await balance(wallet.id), await balance(savings.id)]).toEqual(['70', '30']);
  });

  it('restores an edited transfer with the edited values', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const transferId = await send(wallet, savings, '30');
    await patch(transferId, { fromAmount: '45', note: 'edited' });

    await alice.json(`/api/transfers/${transferId}/trash`, { method: 'POST' });
    expect([await balance(wallet.id), await balance(savings.id)]).toEqual(['100', '0']);
    expect((await patch(transferId, { fromAmount: '50' })).status).toBe(422);
    expect((await alice.json(`/api/transfers/${transferId}`)).body).toMatchObject({ fromAmount: '45', trashed: true });

    expect((await alice.json(`/api/transfers/${transferId}/restore`, { method: 'POST' })).status).toBe(204);
    expect([await balance(wallet.id), await balance(savings.id)]).toEqual(['55', '45']);
    expect((await alice.json(`/api/transfers/${transferId}`)).body).toMatchObject({
      fromAmount: '45',
      toAmount: '45',
      note: 'edited',
      trashed: false,
    });
  });
});

describe('deleting transfers', () => {
  it('deletes a trashed transfer for good and refuses a live one', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const { transferId } = (
      await alice.json('/api/transfers', {
        body: {
          fromAccountId: wallet.id,
          toAccountId: savings.id,
          fromAmount: '30',
          toAmount: '30',
          time: '2026-01-10T12:00:00.000Z',
        },
      })
    ).body;
    const remove = (client: Client = alice) => client.json(`/api/transfers/${transferId}`, { method: 'DELETE' });

    const live = await remove();
    expect(live.status).toBe(409);
    expect(live.body).toMatchObject({ error: 'ConflictError', message: 'only a transfer in the trash can be deleted' });

    await alice.json(`/api/transfers/${transferId}/trash`, { method: 'POST' });
    expect((await remove(bob)).status).toBe(404);
    expect((await remove()).status).toBe(204);
    expect((await alice.json(`/api/transfers/${transferId}`)).status).toBe(404);
    expect((await alice.json<{ items: unknown[] }>('/api/transactions?trashed=true')).body.items).toHaveLength(0);
    expect((await alice.json(`/api/accounts/${wallet.id}`)).body.currentBalance).toBe('100');
    expect((await alice.json(`/api/accounts/${savings.id}`)).body.currentBalance).toBe('0');
  });

  it('answers 404 for an unknown transfer', async () => {
    expect((await alice.json('/api/transfers/missing', { method: 'DELETE' })).status).toBe(404);
  });

  const transferOf = async (from: { id: string }, to: { id: string }, note: string) =>
    (
      await alice.json('/api/transfers', {
        body: {
          fromAccountId: from.id,
          toAccountId: to.id,
          fromAmount: '10',
          toAmount: '10',
          time: '2026-01-10T12:00:00.000Z',
          note,
        },
      })
    ).body as { transferId: string; fromTransactionId: string; toTransactionId: string };
  const trash = () => alice.json<{ items: { id: string }[] }>('/api/transactions?trashed=true');

  it('answers 404 to a second delete and 409 after a restore', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const once = await transferOf(wallet, savings, 'once');
    const back = await transferOf(wallet, savings, 'back');
    await alice.json(`/api/transfers/${once.transferId}/trash`, { method: 'POST' });
    await alice.json(`/api/transfers/${back.transferId}/trash`, { method: 'POST' });

    expect((await alice.json(`/api/transfers/${once.transferId}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json(`/api/transfers/${once.transferId}`, { method: 'DELETE' })).status).toBe(404);

    await alice.json(`/api/transfers/${back.transferId}/restore`, { method: 'POST' });
    expect((await alice.json(`/api/transfers/${back.transferId}`, { method: 'DELETE' })).status).toBe(409);
    expect([
      (await alice.json(`/api/accounts/${wallet.id}`)).body.currentBalance,
      (await alice.json(`/api/accounts/${savings.id}`)).body.currentBalance,
    ]).toEqual(['90', '10']);
  });

  it('leaves the legs of a trashed transfer to the transfer delete: the bulk delete skips them', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const t = await transferOf(wallet, savings, 'pair');
    await alice.json(`/api/transfers/${t.transferId}/trash`, { method: 'POST' });

    const bulk = await alice.json('/api/transactions/bulk-delete', {
      body: { ids: [t.fromTransactionId, t.toTransactionId] },
    });
    expect(bulk.body).toEqual({ processed: 0, skipped: [t.fromTransactionId, t.toTransactionId] });
    expect((await trash()).body.items).toHaveLength(2);
    expect((await alice.json(`/api/transfers/${t.transferId}`)).body.trashed).toBe(true);

    expect((await alice.json(`/api/transfers/${t.transferId}`, { method: 'DELETE' })).status).toBe(204);
    expect((await trash()).body.items).toHaveLength(0);
  });

  it('leaves the expired-trash sweep only what is still in the trash', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const savings = await createAccount(alice, { name: 'Savings', initialBalance: '0' });
    const gone = await transferOf(wallet, savings, 'gone');
    const kept = await transferOf(wallet, savings, 'kept');
    await alice.json(`/api/transfers/${gone.transferId}/trash`, { method: 'POST' });
    await alice.json(`/api/transfers/${kept.transferId}/trash`, { method: 'POST' });
    await env.DB.prepare('UPDATE transactions SET deleted_at = ?')
      .bind(Date.now() - 31 * 24 * 60 * 60 * 1000)
      .run();

    expect((await alice.json(`/api/transfers/${gone.transferId}`, { method: 'DELETE' })).status).toBe(204);
    expect(await purgeExpiredTrash(env)).toBe(2);
    expect(await purgeExpiredTrash(env)).toBe(0);
    expect((await trash()).body.items).toHaveLength(0);
    expect((await alice.json(`/api/transfers/${kept.transferId}`)).status).toBe(404);
    expect((await alice.json(`/api/transfers/${kept.transferId}`, { method: 'DELETE' })).status).toBe(404);
    expect([
      (await alice.json(`/api/accounts/${wallet.id}`)).body.currentBalance,
      (await alice.json(`/api/accounts/${savings.id}`)).body.currentBalance,
    ]).toEqual(['100', '0']);
  });
});

describe('tags', () => {
  const tag = async (client: Client, name: string, color?: string) =>
    (await client.json('/api/tags', { body: { name, ...(color && { color }) } })).body;

  it('creates, renames and deletes tags, refusing a duplicate name per user', async () => {
    const trip = await tag(alice, 'Trip');
    expect(trip).toMatchObject({ name: 'Trip', color: '#6b7280', usage: 0 });
    expect((await alice.json('/api/tags', { body: { name: 'Trip' } })).status).toBe(409);
    expect((await bob.json('/api/tags', { body: { name: 'Trip' } })).status).toBe(201);
    expect((await alice.json('/api/tags', { body: { name: 'x', color: 'red' } })).status).toBe(422);

    const renamed = await alice.json(`/api/tags/${trip.id}`, {
      method: 'PATCH',
      body: { name: 'Holiday', color: '#ff0000' },
    });
    expect(renamed.body).toEqual({ id: trip.id, name: 'Holiday', color: '#ff0000' });
    expect((await bob.json(`/api/tags/${trip.id}`, { method: 'PATCH', body: { name: 'Mine' } })).status).toBe(404);
    expect((await alice.json(`/api/tags/${trip.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json<unknown[]>('/api/tags')).body).toEqual([]);
    expect((await bob.json<unknown[]>('/api/tags')).body).toHaveLength(1);
  });

  it('puts tags on transactions, lists them, filters by tag and counts usage', async () => {
    const account = await createAccount(alice);
    const a = await tag(alice, 'Alpha');
    const b = await tag(alice, 'Beta');
    const first = (await alice.json('/api/transactions', { body: { ...expense(account.id, '5'), note: 'one' } })).body;
    const second = (
      await alice.json('/api/transactions', {
        body: { ...expense(account.id, '6', '2026-01-11T12:00:00.000Z'), note: 'two' },
      })
    ).body;

    const put = (id: string, tagIds: string[]) =>
      alice.json(`/api/transactions/${id}/tags`, { method: 'PUT', body: { tagIds } });
    expect((await put(first.id, [a.id, b.id, a.id])).body.tagIds).toEqual([a.id, b.id]);
    await put(second.id, [b.id]);

    type Row = { note: string; tagIds: string[] };
    const list = async (query = '') => (await alice.json<{ items: Row[] }>(`/api/transactions${query}`)).body.items;
    expect((await list()).map((t) => [t.note, [...t.tagIds].sort()])).toEqual([
      ['two', [b.id]],
      ['one', [a.id, b.id].sort()],
    ]);
    expect((await list(`?tagId=${a.id}`)).map((t) => t.note)).toEqual(['one']);
    expect((await list(`?tagId=${b.id}`)).map((t) => t.note)).toEqual(['two', 'one']);

    const usage = (await alice.json<{ name: string; usage: number }[]>('/api/tags')).body;
    expect(usage.map((t) => [t.name, t.usage])).toEqual([
      ['Alpha', 1],
      ['Beta', 2],
    ]);

    await put(first.id, []);
    expect(await list(`?tagId=${a.id}`)).toEqual([]);
    // Deleting a tag removes it from the transactions but keeps them.
    await alice.json(`/api/tags/${b.id}`, { method: 'DELETE' });
    expect((await list()).map((t) => t.tagIds)).toEqual([[], []]);
  });

  it('refuses another user’s tags and transactions', async () => {
    const account = await createAccount(alice);
    const mine = await tag(alice, 'Mine');
    const theirs = await tag(bob, 'Theirs');
    const tx = (await alice.json('/api/transactions', { body: expense(account.id, '5') })).body;
    expect(
      (await alice.json(`/api/transactions/${tx.id}/tags`, { method: 'PUT', body: { tagIds: [theirs.id] } })).status,
    ).toBe(404);
    expect(
      (await bob.json(`/api/transactions/${tx.id}/tags`, { method: 'PUT', body: { tagIds: [theirs.id] } })).status,
    ).toBe(404);
    expect(
      (await alice.json(`/api/transactions/${tx.id}/tags`, { method: 'PUT', body: { tagIds: [mine.id] } })).status,
    ).toBe(200);
  });
});

describe('payees', () => {
  const payee = async (client: Client, name: string, aliases?: string[]) =>
    (await client.json('/api/payees', { body: { name, aliases } })).body;

  it('creates payees with aliases, renames and deletes them, refusing duplicates per user', async () => {
    const shop = await payee(alice, 'Corner Shop', ['SHOP 123', 'CORNER SHP', 'SHOP 123']);
    expect(shop).toMatchObject({ name: 'Corner Shop', aliases: ['SHOP 123', 'CORNER SHP'], usage: 0 });
    expect((await alice.json('/api/payees', { body: { name: 'Corner Shop' } })).status).toBe(409);
    // An alias taken by another payee refuses the whole create, leaving no half-written payee behind.
    expect((await alice.json('/api/payees', { body: { name: 'Other', aliases: ['SHOP 123'] } })).status).toBe(409);
    expect((await bob.json('/api/payees', { body: { name: 'Corner Shop', aliases: ['SHOP 123'] } })).status).toBe(201);

    const list = (await alice.json<{ name: string; aliases: string[] }[]>('/api/payees')).body;
    expect(list.map((p) => [p.name, p.aliases])).toEqual([['Corner Shop', ['CORNER SHP', 'SHOP 123']]]);

    const renamed = await alice.json(`/api/payees/${shop.id}`, { method: 'PATCH', body: { name: 'Shop' } });
    expect(renamed.body).toEqual({ id: shop.id, name: 'Shop' });
    expect((await bob.json(`/api/payees/${shop.id}`, { method: 'PATCH', body: { name: 'Mine' } })).status).toBe(404);
    expect((await alice.json(`/api/payees/${shop.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json<unknown[]>('/api/payees')).body).toEqual([]);
    expect((await bob.json<unknown[]>('/api/payees')).body).toHaveLength(1);
  });

  it('replaces aliases as a whole and refuses an alias that another payee owns', async () => {
    const a = await payee(alice, 'A', ['x']);
    const b = await payee(alice, 'B');
    const put = (id: string, list: string[]) =>
      alice.json(`/api/payees/${id}/aliases`, { method: 'PUT', body: { aliases: list } });
    expect((await put(b.id, ['x'])).status).toBe(409);
    expect((await put(a.id, ['y', 'z'])).body).toEqual({ aliases: ['y', 'z'] });
    expect((await put(b.id, ['x'])).status).toBe(200);
    expect((await put('missing', [])).status).toBe(404);
    expect((await bob.json(`/api/payees/${a.id}/aliases`, { method: 'PUT', body: { aliases: [] } })).status).toBe(404);
  });

  it('sets the payee of a transaction, filters by it, counts usage and keeps transactions on delete', async () => {
    const account = await createAccount(alice);
    const shop = await payee(alice, 'Shop');
    const first = (await alice.json('/api/transactions', { body: { ...expense(account.id, '5'), note: 'one' } })).body;
    await alice.json('/api/transactions', {
      body: { ...expense(account.id, '6', '2026-01-11T12:00:00.000Z'), note: 'two' },
    });
    const set = (payeeId: string | null) =>
      alice.json(`/api/transactions/${first.id}/payee`, { method: 'PUT', body: { payeeId } });
    expect((await set(shop.id)).body).toEqual({ payeeId: shop.id });

    type Row = { note: string; payeeId: string | null };
    const list = async (query = '') => (await alice.json<{ items: Row[] }>(`/api/transactions${query}`)).body.items;
    expect((await list(`?payeeId=${shop.id}`)).map((t) => t.note)).toEqual(['one']);
    expect((await alice.json<{ usage: number }[]>('/api/payees')).body[0]!.usage).toBe(1);

    await alice.json(`/api/payees/${shop.id}`, { method: 'DELETE' });
    expect((await list()).map((t) => t.payeeId)).toEqual([null, null]);

    expect((await set(null)).body).toEqual({ payeeId: null });
  });

  it('refuses another user’s payees and transactions', async () => {
    const account = await createAccount(alice);
    const theirs = await payee(bob, 'Theirs');
    const tx = (await alice.json('/api/transactions', { body: expense(account.id, '5') })).body;
    const put = (client: Client, id: string, payeeId: string | null) =>
      client.json(`/api/transactions/${id}/payee`, { method: 'PUT', body: { payeeId } });
    expect((await put(alice, tx.id, theirs.id)).status).toBe(404);
    expect((await put(bob, tx.id, theirs.id)).status).toBe(404);
    expect((await put(alice, 'missing', null)).status).toBe(404);
  });
});

describe('budget', () => {
  const category = async (client: Client, name: string, parentId?: string) =>
    (await client.json('/api/categories', { body: { name, color: '#ff0000', parentId } })).body;
  const line = (client: Client, name: string, categoryIds: string[] = []) =>
    client.json('/api/budget/lines', { body: { name, categoryIds } });
  const assign = (client: Client, id: string, month: string, amount: string) =>
    client.json(`/api/budget/lines/${id}/assignments/${month}`, { method: 'PUT', body: { amount } });
  const budget = async (client: Client, month = '2026-01') => (await client.json(`/api/budget?month=${month}`)).body;
  const post = (client: Client, body: Record<string, unknown>) => client.json('/api/transactions', { body });

  it('shows assigned, spent and remaining per line, netting refunds and counting only the month', async () => {
    const account = await createAccount(alice);
    const food = await category(alice, 'Food');
    const fun = await category(alice, 'Fun');
    const groceries = (await line(alice, 'Groceries', [food.id])).body;
    await assign(alice, groceries.id, '2026-01', '200');

    await post(alice, { ...expense(account.id, '30.50'), categoryId: food.id });
    await post(alice, { ...expense(account.id, '10', '2026-01-31T23:59:59.000Z'), categoryId: food.id });
    // A refund lowers the spending; other months and uncategorised-by-line spending stay out of the line.
    await post(alice, {
      accountId: account.id,
      type: 'income',
      amount: '5',
      refAmount: '5',
      time: '2026-01-12T12:00:00.000Z',
      categoryId: food.id,
    });
    await post(alice, { ...expense(account.id, '99', '2026-02-01T00:00:00.000Z'), categoryId: food.id });
    await post(alice, { ...expense(account.id, '7'), categoryId: fun.id });
    // Income outside every line is a salary, not a refund: it does not turn `unbudgeted` negative.
    await post(alice, {
      accountId: account.id,
      type: 'income',
      amount: '900',
      refAmount: '900',
      time: '2026-01-02T12:00:00.000Z',
    });

    const january = await budget(alice);
    expect(january.lines).toEqual([
      {
        id: groceries.id,
        name: 'Groceries',
        categoryIds: [food.id],
        carry: 'none',
        groupId: null,
        note: null,
        assigned: '200',
        carriedIn: '0',
        spent: '35.5',
        remaining: '164.5',
      },
    ]);
    expect(january.unbudgeted).toBe('7');
    expect(january.totals).toEqual({ assigned: '200', carriedIn: '0', spent: '35.5', remaining: '164.5' });

    const february = await budget(alice, '2026-02');
    expect(february.lines[0]).toMatchObject({ assigned: '0', spent: '99', remaining: '-99' });
  });

  it('carries a leftover to the next months according to the line mode', async () => {
    const account = await createAccount(alice);
    const food = await category(alice, 'Food');
    const fun = await category(alice, 'Fun');
    const floor = (
      await alice.json('/api/budget/lines', { body: { name: 'Food', categoryIds: [food.id], carry: 'floor' } })
    ).body;
    const signed = (
      await alice.json('/api/budget/lines', { body: { name: 'Fun', categoryIds: [fun.id], carry: 'signed' } })
    ).body;
    for (const id of [floor.id, signed.id]) {
      await assign(alice, id, '2026-01', '100');
      await assign(alice, id, '2026-02', '100');
    }
    await post(alice, { ...expense(account.id, '70', '2026-01-10T12:00:00.000Z'), categoryId: food.id });
    await post(alice, { ...expense(account.id, '130', '2026-01-10T12:00:00.000Z'), categoryId: fun.id });
    // Spending before the first assignment is ignored.
    await post(alice, { ...expense(account.id, '5', '2025-12-10T12:00:00.000Z'), categoryId: food.id });

    const lineOf = (body: { lines: { id: string }[] }, id: string) => body.lines.find((l) => l.id === id);
    const january = await budget(alice, '2026-01');
    expect(lineOf(january, floor.id)).toMatchObject({ carriedIn: '0', remaining: '30' });
    const february = await budget(alice, '2026-02');
    expect(lineOf(february, floor.id)).toMatchObject({ carry: 'floor', carriedIn: '30', remaining: '130' });
    // An overspend of 30 in January lowers February's room for the signed line only.
    expect(lineOf(february, signed.id)).toMatchObject({ carry: 'signed', carriedIn: '-30', remaining: '70' });
    expect(february.totals).toMatchObject({ assigned: '200', carriedIn: '0', remaining: '200' });
  });

  it('changes the carry mode without touching the rest of a line, and refuses an unknown mode', async () => {
    const food = await category(alice, 'Food');
    const created = (await alice.json('/api/budget/lines', { body: { name: 'Food', categoryIds: [food.id] } })).body;
    expect(created.carry).toBe('none');
    const patched = await alice.json(`/api/budget/lines/${created.id}`, { method: 'PATCH', body: { carry: 'signed' } });
    expect(patched.body).toEqual({ id: created.id, name: 'Food', carry: 'signed', groupId: null });
    const after = (await budget(alice)).lines[0];
    expect(after).toMatchObject({ name: 'Food', carry: 'signed', categoryIds: [food.id] });
    expect(
      (await alice.json(`/api/budget/lines/${created.id}`, { method: 'PATCH', body: { carry: 'all' } })).status,
    ).toBe(422);
  });

  it('copies assignments to another month without overwriting what is already set', async () => {
    const one = (await line(alice, 'One')).body;
    const two = (await line(alice, 'Two')).body;
    const theirs = (await line(bob, 'Theirs')).body;
    await assign(alice, one.id, '2026-01', '10');
    await assign(alice, two.id, '2026-01', '20');
    await assign(alice, two.id, '2026-02', '99');
    await assign(bob, theirs.id, '2026-01', '5');

    const copy = (client: Client, from: string, to: string) => client.json('/api/budget/copy', { body: { from, to } });
    expect((await copy(alice, '2026-01', '2026-02')).body).toEqual({ copied: 1 });
    const february = await budget(alice, '2026-02');
    expect(february.lines.map((l: { assigned: string }) => l.assigned)).toEqual(['10', '99']);
    expect((await copy(alice, '2026-01', '2026-02')).body).toEqual({ copied: 0 });
    expect((await budget(bob, '2026-02')).lines[0].assigned).toBe('0');
    expect((await copy(alice, '2026-01', '2026-01')).status).toBe(422);
    expect((await copy(alice, '2026-13', '2026-02')).status).toBe(422);
  });

  it('skips trashed, planned, transfer and excluded rows', async () => {
    const account = await createAccount(alice);
    const other = await createAccount(alice, { name: 'Other' });
    const food = await category(alice, 'Food');
    await line(alice, 'Food', [food.id]);
    const trashed = (await post(alice, { ...expense(account.id, '1'), categoryId: food.id })).body;
    await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' });
    await post(alice, { ...expense(account.id, '2'), categoryId: food.id, isPlanned: true });
    const excluded = (await post(alice, { ...expense(account.id, '4'), categoryId: food.id })).body;
    await alice.json('/api/transactions/bulk-update', { body: { ids: [excluded.id], excludeFromStats: true } });
    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: account.id,
        toAccountId: other.id,
        fromAmount: '8',
        toAmount: '8',
        refAmount: '8',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);
    await post(alice, { ...expense(account.id, '16'), categoryId: food.id });
    const result = await budget(alice);
    expect(result.lines[0].spent).toBe('16');
    expect(result.unbudgeted).toBe('0');
  });

  it('gives a subcategory to the nearest line that claims it', async () => {
    const account = await createAccount(alice);
    const food = await category(alice, 'Food');
    const cafe = await category(alice, 'Cafe', food.id);
    const bread = await category(alice, 'Bread', food.id);
    const eatingOut = (await line(alice, 'Eating out', [cafe.id])).body;
    const groceries = (await line(alice, 'Groceries', [food.id])).body;
    await post(alice, { ...expense(account.id, '3'), categoryId: cafe.id });
    await post(alice, { ...expense(account.id, '5', '2026-01-11T12:00:00.000Z'), categoryId: bread.id });
    await post(alice, { ...expense(account.id, '9', '2026-01-12T12:00:00.000Z'), categoryId: food.id });
    const spent = Object.fromEntries((await budget(alice)).lines.map((l: any) => [l.id, l.spent]));
    expect(spent).toEqual({ [eatingOut.id]: '3', [groceries.id]: '14' });
  });

  it('manages lines: one line per category, rename, replace categories, delete', async () => {
    const food = await category(alice, 'Food');
    const fun = await category(alice, 'Fun');
    const a = (await line(alice, 'A', [food.id])).body;
    expect((await line(alice, 'B', [food.id])).status).toBe(409);
    expect((await alice.json<{ lines: unknown[] }>('/api/budget')).body.lines).toHaveLength(1);
    expect((await line(alice, 'B', ['missing'])).status).toBe(404);
    expect((await line(alice, '  ')).status).toBe(422);

    const moved = await alice.json(`/api/budget/lines/${a.id}`, {
      method: 'PATCH',
      body: { name: 'Renamed', categoryIds: [fun.id] },
    });
    expect(moved.body).toEqual({ id: a.id, name: 'Renamed', carry: 'none', groupId: null });
    expect((await line(alice, 'B', [food.id])).status).toBe(201);
    expect((await budget(alice)).lines.map((l: any) => [l.name, l.categoryIds])).toEqual([
      ['Renamed', [fun.id]],
      ['B', [food.id]],
    ]);
    expect((await alice.json(`/api/budget/lines/${a.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json(`/api/budget/lines/${a.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('validates assignments and replaces or removes them', async () => {
    const a = (await line(alice, 'A')).body;
    expect((await assign(alice, a.id, '2026-13', '5')).status).toBe(422);
    expect((await assign(alice, a.id, '2026-01', '-5')).status).toBe(422);
    expect((await assign(alice, a.id, '2026-01', 'abc')).status).toBe(422);
    await assign(alice, a.id, '2026-01', '50');
    expect((await assign(alice, a.id, '2026-01', '75.5')).body).toMatchObject({ amount: '75.5' });
    expect((await budget(alice)).lines[0].assigned).toBe('75.5');
    await assign(alice, a.id, '2026-01', '0');
    expect((await budget(alice)).lines[0].assigned).toBe('0');
    expect((await alice.json('/api/budget?month=2026-1')).status).toBe(422);
  });

  it('keeps budgets private to their owner', async () => {
    const food = await category(alice, 'Food');
    const a = (await line(alice, 'A', [food.id])).body;
    expect((await line(bob, 'B', [food.id])).status).toBe(404);
    expect((await assign(bob, a.id, '2026-01', '5')).status).toBe(404);
    expect((await bob.json(`/api/budget/lines/${a.id}`, { method: 'PATCH', body: { name: 'x' } })).status).toBe(404);
    expect((await bob.json(`/api/budget/lines/${a.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await budget(bob)).lines).toEqual([]);
  });
});

describe('goals', () => {
  const goal = async (client: Client, body: Record<string, unknown> = {}) =>
    (await client.json('/api/goals', { body: { name: 'Holiday', currencyCode: 'USD', targetAmount: '1000', ...body } }))
      .body;
  const link = (client: Client, id: string, accounts: Record<string, unknown>[]) =>
    client.json(`/api/goals/${id}/accounts`, { method: 'PUT', body: { accounts } });

  it('creates, updates and deletes goals, validating the input', async () => {
    const created = await goal(alice, { targetDate: '2999-01-31' });
    expect(created).toMatchObject({
      name: 'Holiday',
      status: 'active',
      backed: '0',
      remaining: '1000',
      percent: 0,
      progress: 'no_accounts',
    });
    expect(
      (await alice.json('/api/goals', { body: { name: '', currencyCode: 'USD', targetAmount: '1' } })).status,
    ).toBe(422);
    expect(
      (await alice.json('/api/goals', { body: { name: 'x', currencyCode: 'USD', targetAmount: '0' } })).status,
    ).toBe(422);
    expect(
      (await alice.json('/api/goals', { body: { name: 'x', currencyCode: 'ZZZ', targetAmount: '1' } })).status,
    ).toBe(422);

    const patched = await alice.json(`/api/goals/${created.id}`, {
      method: 'PATCH',
      body: { name: 'Trip', targetAmount: '2000', status: 'paused', targetDate: null },
    });
    expect(patched.body).toMatchObject({ name: 'Trip', targetAmount: '2000', status: 'paused', targetDate: null });
    expect((await bob.json(`/api/goals/${created.id}`, { method: 'PATCH', body: { name: 'Mine' } })).status).toBe(404);
    expect((await bob.json<unknown[]>('/api/goals')).body).toEqual([]);
    expect((await alice.json(`/api/goals/${created.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json(`/api/goals/${created.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('measures progress from the balances of the linked accounts', async () => {
    const wallet = await createAccount(alice, { initialBalance: '250' });
    const g = await goal(alice, { targetAmount: '1000', targetDate: '2999-01-15' });
    const linked = await link(alice, g.id, [{ accountId: wallet.id, sharePercent: '50' }]);
    expect(linked.body).toMatchObject({ backed: '125', remaining: '875', percent: 12, progress: 'in_progress' });
    expect(linked.body.accounts).toEqual([
      { accountId: wallet.id, sharePercent: '50', fixedAmount: null, backed: '125', rateMissing: false },
    ]);
    expect(Number(linked.body.monthlyNeeded)).toBeGreaterThan(0);

    await alice.json('/api/transactions', { body: { ...expense(wallet.id, '10'), type: 'income' } });
    const reached = await link(alice, g.id, [{ accountId: wallet.id, fixedAmount: '260' }]);
    expect(reached.body).toMatchObject({ backed: '260', percent: 26 });
    await alice.json(`/api/goals/${g.id}`, { method: 'PATCH', body: { targetAmount: '200' } });
    const list = (await alice.json<{ progress: string; percent: number; monthlyNeeded: string | null }[]>('/api/goals'))
      .body;
    expect(list[0]).toMatchObject({ progress: 'reached', percent: 100, monthlyNeeded: null });
  });

  it('counts an account in another currency at the latest stored rate and flags a missing rate', async () => {
    const euro = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '200' });
    const g = await goal(alice, { targetAmount: '1000' });

    // No rate between EUR and USD yet: the account counts as zero, visibly.
    const missing = await link(alice, g.id, [{ accountId: euro.id, sharePercent: '50' }]);
    expect(missing.status).toBe(200);
    expect(missing.body.backed).toBe('0');
    expect(missing.body.accounts[0]).toMatchObject({ backed: '0', rateMissing: true });

    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2020-01-01', rate: '1.1' },
      { baseCode: 'EUR', quoteCode: 'USD', date: '2020-02-01', rate: '1.25' },
    ]);
    const converted = (await alice.json<{ id: string; backed: string; accounts: unknown[] }[]>('/api/goals')).body[0]!;
    // Half of 200 EUR at the newest quote 1.25.
    expect(converted.backed).toBe('125');
    expect(converted.accounts[0]).toMatchObject({ backed: '125', rateMissing: false });

    // A fixed amount is taken from the account's own currency before it is converted.
    const fixed = await link(alice, g.id, [{ accountId: euro.id, fixedAmount: '80' }]);
    expect(fixed.body.backed).toBe('100');
  });

  it('serves fixed amounts first, then splits the rest by share, across goals', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    const first = await goal(alice, { name: 'First' });
    const second = await goal(alice, { name: 'Second' });
    const third = await goal(alice, { name: 'Third' });
    await link(alice, first.id, [{ accountId: wallet.id, fixedAmount: '30' }]);
    await link(alice, second.id, [{ accountId: wallet.id, sharePercent: '50' }]);
    await link(alice, third.id, [{ accountId: wallet.id, sharePercent: '50' }]);
    const backed = Object.fromEntries(
      (await alice.json<{ name: string; backed: string }[]>('/api/goals')).body.map((g) => [g.name, g.backed]),
    );
    expect(backed).toEqual({ First: '30', Second: '35', Third: '35' });
  });

  it('refuses shares above 100% per account, wrong currencies and foreign accounts, and frees archived goals', async () => {
    const wallet = await createAccount(alice, { initialBalance: '100' });
    await createAccount(alice, { name: 'Euro', currencyCode: 'EUR' });
    const theirs = await createAccount(bob);
    const a = await goal(alice, { name: 'A' });
    const b = await goal(alice, { name: 'B' });
    expect((await link(alice, a.id, [{ accountId: wallet.id, sharePercent: '70' }])).status).toBe(200);
    const over = await link(alice, b.id, [{ accountId: wallet.id, sharePercent: '40' }]);
    expect(over.status).toBe(409);
    expect(over.body).toEqual({ error: 'share_over_capacity', accountId: wallet.id });
    expect((await link(alice, b.id, [{ accountId: wallet.id, sharePercent: '30.5' }])).status).toBe(409);
    expect((await link(alice, b.id, [{ accountId: wallet.id, sharePercent: '30' }])).status).toBe(200);

    expect((await link(alice, b.id, [{ accountId: theirs.id, sharePercent: '10' }])).status).toBe(404);
    expect((await link(alice, b.id, [{ accountId: wallet.id }])).status).toBe(422);
    expect((await link(alice, b.id, [{ accountId: wallet.id, sharePercent: '10', fixedAmount: '5' }])).status).toBe(
      422,
    );
    expect((await link(alice, b.id, [{ accountId: wallet.id, sharePercent: '101' }])).status).toBe(422);
    expect((await link(bob, b.id, [])).status).toBe(404);

    // An archived goal stops holding its share and its backing.
    await alice.json(`/api/goals/${a.id}`, { method: 'PATCH', body: { status: 'archived' } });
    expect((await link(alice, b.id, [{ accountId: wallet.id, sharePercent: '100' }])).status).toBe(200);
    const archived = (await alice.json<{ id: string; backed: string }[]>('/api/goals')).body.find((g) => g.id === a.id);
    expect(archived?.backed).toBe('0');
  });

  it('marks a goal past its date as overdue and drops links with the account', async () => {
    const wallet = await createAccount(alice, { initialBalance: '10' });
    const g = await goal(alice, { targetDate: '2000-01-01' });
    expect((await link(alice, g.id, [{ accountId: wallet.id, sharePercent: '100' }])).body.progress).toBe('overdue');
    await alice.json(`/api/accounts/${wallet.id}`, { method: 'DELETE' });
    expect((await alice.json<{ accounts: unknown[] }[]>('/api/goals')).body[0]!.accounts).toEqual([]);
  });
});

describe('recurring payments', () => {
  const rule = (client: Client, accountId: string, body: Record<string, unknown> = {}) =>
    client.json('/api/recurring', {
      body: {
        name: 'Rent',
        accountId,
        type: 'expense',
        amount: '40',
        unit: 'month',
        startDate: '2026-01-31',
        ...body,
      },
    });
  const transactions = async (client: Client) =>
    (await client.json<{ items: { time: string; amount: string; note: string }[] }>('/api/transactions')).body.items;
  const balance = async (client: Client, id: string) =>
    (await client.json<{ currentBalance: string }>(`/api/accounts/${id}`)).body.currentBalance;

  it('creates, updates and deletes rules, validating the input and keeping users apart', async () => {
    const account = await createAccount(alice);
    const created = await rule(alice, account.id, { endDate: '2026-12-31' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: 'Rent',
      interval: 1,
      nextDate: '2026-01-31',
      autoRecord: false,
      status: 'active',
    });

    expect((await rule(alice, account.id, { name: ' ' })).status).toBe(422);
    expect((await rule(alice, account.id, { amount: '0' })).status).toBe(422);
    expect((await rule(alice, account.id, { startDate: '2026-02-30' })).status).toBe(422);
    expect((await rule(alice, account.id, { unit: 'fortnight' })).status).toBe(422);
    expect((await rule(alice, account.id, { interval: 0 })).status).toBe(422);
    expect((await rule(alice, account.id, { endDate: '2025-12-31' })).status).toBe(422);
    expect((await rule(bob, account.id)).status).toBe(404);
    expect((await rule(alice, account.id, { categoryId: 'missing' })).status).toBe(404);

    const patched = await alice.json(`/api/recurring/${created.body.id}`, {
      method: 'PATCH',
      body: { name: 'Flat', amount: '45.5', status: 'paused', autoRecord: true },
    });
    expect(patched.body).toMatchObject({ name: 'Flat', amount: '45.5', status: 'paused', autoRecord: true });
    // An end date before the next occurrence ends the rule.
    await alice.json(`/api/recurring/${created.body.id}/skip`, { method: 'POST' });
    const ended = await alice.json(`/api/recurring/${created.body.id}`, {
      method: 'PATCH',
      body: { endDate: '2026-02-01' },
    });
    expect(ended.body.nextDate).toBeNull();
    const tooEarly = await alice.json(`/api/recurring/${created.body.id}`, {
      method: 'PATCH',
      body: { endDate: '2026-01-15' },
    });
    expect(tooEarly.status).toBe(422);
    expect((await bob.json(`/api/recurring/${created.body.id}`, { method: 'PATCH', body: { name: 'x' } })).status).toBe(
      404,
    );
    expect((await bob.json<unknown[]>('/api/recurring')).body).toEqual([]);
    expect((await alice.json(`/api/recurring/${created.body.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await alice.json(`/api/recurring/${created.body.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('records the next occurrence on demand, moves on, and stops at the end date', async () => {
    const account = await createAccount(alice, { initialBalance: '100' });
    const created = (await rule(alice, account.id, { endDate: '2026-03-31', note: 'Monthly rent' })).body;

    expect((await alice.json(`/api/recurring/${created.id}/record`, { method: 'POST' })).body).toEqual({ recorded: 1 });
    expect(await balance(alice, account.id)).toBe('60');
    expect(await transactions(alice)).toMatchObject([
      { time: '2026-01-31T12:00:00.000Z', amount: '40', note: 'Monthly rent' },
    ]);
    expect((await alice.json<{ nextDate: string }[]>('/api/recurring')).body[0]!.nextDate).toBe('2026-02-28');

    const skipped = await alice.json(`/api/recurring/${created.id}/skip`, { method: 'POST' });
    expect(skipped.body.nextDate).toBe('2026-03-31');
    expect(await balance(alice, account.id)).toBe('60');

    await alice.json(`/api/recurring/${created.id}/record`, { method: 'POST' });
    expect((await alice.json<{ nextDate: null }[]>('/api/recurring')).body[0]!.nextDate).toBeNull();
    expect((await alice.json(`/api/recurring/${created.id}/record`, { method: 'POST' })).status).toBe(409);
    expect((await alice.json(`/api/recurring/${created.id}/skip`, { method: 'POST' })).status).toBe(409);
    expect((await bob.json(`/api/recurring/${created.id}/record`, { method: 'POST' })).status).toBe(404);
  });

  it('records everything that is due once, skipping paused and manual rules', async () => {
    const account = await createAccount(alice, { initialBalance: '1000' });
    await rule(alice, account.id, { autoRecord: true });
    await rule(alice, account.id, { name: 'Manual', autoRecord: false });
    const paused = (await rule(alice, account.id, { name: 'Paused', autoRecord: true })).body;
    await alice.json(`/api/recurring/${paused.id}`, { method: 'PATCH', body: { status: 'paused' } });
    await rule(alice, account.id, { name: 'Later', autoRecord: true, startDate: '2026-05-01' });

    expect(await recordDueRecurring(env, '2026-04-15')).toBe(3);
    expect((await transactions(alice)).map((t) => t.time.slice(0, 10))).toEqual([
      '2026-03-31',
      '2026-02-28',
      '2026-01-31',
    ]);
    expect(await balance(alice, account.id)).toBe('880');
    const next = (await alice.json<{ name: string; nextDate: string }[]>('/api/recurring')).body;
    expect(Object.fromEntries(next.map((r) => [r.name, r.nextDate]))).toEqual({
      Rent: '2026-04-30',
      Manual: '2026-01-31',
      Paused: '2026-01-31',
      Later: '2026-05-01',
    });

    // Running again the same day records nothing more.
    expect(await recordDueRecurring(env, '2026-04-15')).toBe(0);
    expect(await balance(alice, account.id)).toBe('880');
  });

  it('never records an occurrence twice, even when the rule was not advanced after a crash', async () => {
    const account = await createAccount(alice, { initialBalance: '100' });
    const created = (await rule(alice, account.id, { autoRecord: true })).body;
    expect(await recordDueRecurring(env, '2026-01-31')).toBe(1);

    // A run that died after the insert would leave the rule on the occurrence that is already recorded.
    await env.DB.prepare('UPDATE recurring_payments SET next_date = ? WHERE id = ?')
      .bind('2026-01-31', created.id)
      .run();
    expect(await recordDueRecurring(env, '2026-01-31')).toBe(0);
    expect(await balance(alice, account.id)).toBe('60');
    expect(await transactions(alice)).toHaveLength(1);
    expect((await alice.json<{ nextDate: string }[]>('/api/recurring')).body[0]!.nextDate).toBe('2026-02-28');
  });

  it('gives each rule its amount in the base currency at the newest stored rate, or null without one', async () => {
    const usd = await createAccount(alice);
    const own = (await rule(alice, usd.id, { amount: '40.5' })).body;
    // Without a base currency the base value is the amount itself.
    expect(own.refAmount).toBe('40.5');

    await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    const pln = await createAccount(alice, { name: 'Złoty', currencyCode: 'PLN', initialBalance: '0' });
    const eur = await createAccount(alice, { name: 'Euro', currencyCode: 'EUR', initialBalance: '0' });
    const local = (await rule(alice, pln.id, { name: 'Local', amount: '12.34' })).body;
    expect(local.refAmount).toBe('12.34');
    // No EUR/PLN rate is stored yet.
    const foreign = (await rule(alice, eur.id, { name: 'Foreign', amount: '10' })).body;
    expect(foreign.refAmount).toBeNull();

    await storeRates(getDb(env.DB), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-10', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: '2026-01-10', rate: '4.333' },
    ]);
    const patched = await alice.json(`/api/recurring/${foreign.id}`, { method: 'PATCH', body: { amount: '10.01' } });
    // 10.01 × 4.333 = 43.37333, rounded to the złoty's 2 decimals.
    expect(patched.body.refAmount).toBe('43.37');

    const listed = (await alice.json<{ name: string; refAmount: string | null }[]>('/api/recurring')).body;
    expect(Object.fromEntries(listed.map((r) => [r.name, r.refAmount]))).toEqual({
      Rent: '140.39', // 40.5 USD × 0.8 EUR × 4.333 = 140.3892, through the EUR pivot
      Local: '12.34',
      Foreign: '43.37',
    });
    const skipped = await alice.json(`/api/recurring/${local.id}/skip`, { method: 'POST' });
    expect(skipped.body.refAmount).toBe('12.34');
  });

  it('removes the rules of a deleted account and keeps the recorded transactions of a deleted rule', async () => {
    const account = await createAccount(alice);
    const created = (await rule(alice, account.id)).body;
    await alice.json(`/api/recurring/${created.id}/record`, { method: 'POST' });
    await alice.json(`/api/recurring/${created.id}`, { method: 'DELETE' });
    expect(await transactions(alice)).toHaveLength(1);

    await rule(alice, account.id);
    const other = await createAccount(alice, { name: 'Other' });
    await alice.json(`/api/accounts/${other.id}`, { method: 'DELETE' });
    expect((await alice.json<unknown[]>('/api/recurring')).body).toHaveLength(1);
  });
});

describe('analytics', () => {
  const overview = async (client: Client, query = '') => (await client.json(`/api/analytics/overview${query}`)).body;
  const post = (client: Client, body: Record<string, unknown>) => client.json('/api/transactions', { body });
  const income = (accountId: string, amount: string, time: string) => ({
    accountId,
    type: 'income',
    amount,
    refAmount: amount,
    time,
  });

  it('totals the month, ranks net spending by category and lists the trend oldest first', async () => {
    const account = await createAccount(alice, { initialBalance: '100' });
    const food = (await alice.json('/api/categories', { body: { name: 'Food', color: '#ff0000' } })).body;
    const fun = (await alice.json('/api/categories', { body: { name: 'Fun', color: '#00ff00' } })).body;

    await post(alice, income(account.id, '1000', '2026-03-05T12:00:00.000Z'));
    await post(alice, { ...expense(account.id, '60.5', '2026-03-06T12:00:00.000Z'), categoryId: food.id });
    await post(alice, { ...expense(account.id, '20', '2026-03-31T23:59:59.000Z'), categoryId: fun.id });
    await post(alice, { ...expense(account.id, '15', '2026-03-07T12:00:00.000Z') });
    await post(alice, { ...income(account.id, '10', '2026-03-08T12:00:00.000Z'), categoryId: food.id });
    await post(alice, { ...expense(account.id, '30', '2026-02-10T12:00:00.000Z'), categoryId: food.id });
    await post(alice, income(account.id, '500', '2026-04-01T00:00:00.000Z'));

    const march = await overview(alice, '?month=2026-03&months=3');
    expect(march.month).toBe('2026-03');
    expect(march.totals).toEqual({ month: '2026-03', income: '1010', expense: '95.5', net: '914.5' });
    expect(march.byCategory).toEqual([
      { categoryId: food.id, amount: '50.5' },
      { categoryId: fun.id, amount: '20' },
      { categoryId: null, amount: '15' },
    ]);
    expect(march.trend).toEqual([
      { month: '2026-01', income: '0', expense: '0', net: '0' },
      { month: '2026-02', income: '0', expense: '30', net: '-30' },
      { month: '2026-03', income: '1010', expense: '95.5', net: '914.5' },
    ]);
    expect(march.netWorth).toBe('1484.5');
  });

  it('reports the net worth at the end of each trend month from the balance history', async () => {
    const account = await createAccount(alice, { initialBalance: '100', refInitialBalance: '100' });
    await post(alice, income(account.id, '50', '2026-02-10T12:00:00.000Z'));
    await post(alice, expense(account.id, '30', '2026-03-05T12:00:00.000Z'));
    await post(alice, expense(account.id, '20', '2026-03-20T12:00:00.000Z'));
    // An account that stays out of the statistics does not count either.
    const hidden = await createAccount(alice, { name: 'Hidden', initialBalance: '1000', refInitialBalance: '1000' });
    await alice.json(`/api/accounts/${hidden.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    await post(alice, expense(hidden.id, '5', '2026-02-11T12:00:00.000Z'));

    const body = await overview(alice, '?month=2026-04&months=4');
    // Accounts were created "now", so the early months show nothing until a transaction exists.
    expect(body.netWorthTrend).toEqual([
      { month: '2026-01', netWorth: '0' },
      { month: '2026-02', netWorth: '150' },
      { month: '2026-03', netWorth: '100' },
      { month: '2026-04', netWorth: '100' },
    ]);
    expect(body.netWorth).toBe('100');
  });

  it('counts a real transaction dated after today in the net worth only from its day', async () => {
    const account = await createAccount(alice, { initialBalance: '100', refInitialBalance: '100' });
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();
    await post(alice, income(account.id, '50', day(-1)));
    await post(alice, expense(account.id, '30', day(2)));

    const body = await overview(alice, `?month=${day(0).slice(0, 7)}&months=2`);
    expect(body.netWorth).toBe('150');
    expect(body.netWorthTrend.at(-1).netWorth).toBe('150');
    // The account's own balance still includes the later transaction.
    expect((await alice.json(`/api/accounts/${account.id}`)).body.refCurrentBalance).toBe('120');
  });

  it('counts only real money movement and leaves out excluded accounts', async () => {
    const account = await createAccount(alice, { initialBalance: '100' });
    const hidden = await createAccount(alice, { name: 'Hidden', initialBalance: '100' });
    await alice.json(`/api/accounts/${hidden.id}`, { method: 'PATCH', body: { excludeFromStats: true } });
    const other = await createAccount(alice, { name: 'Other', initialBalance: '0' });

    const trashed = (await post(alice, expense(account.id, '1'))).body;
    await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' });
    await post(alice, { ...expense(account.id, '2'), isPlanned: true });
    const excluded = (await post(alice, expense(account.id, '4'))).body;
    await alice.json('/api/transactions/bulk-update', { body: { ids: [excluded.id], excludeFromStats: true } });
    await alice.json('/api/transfers', {
      body: {
        fromAccountId: account.id,
        toAccountId: other.id,
        fromAmount: '8',
        toAmount: '8',
        refAmount: '8',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    await post(alice, expense(hidden.id, '32'));
    await post(alice, expense(account.id, '16'));

    const result = await overview(alice, '?month=2026-01');
    expect(result.totals).toMatchObject({ income: '0', expense: '16' });
    // The hidden account's 100 less 32 is not part of the net worth either.
    expect(result.netWorth).toBe(String(100 - 4 - 8 - 16 + 8));
  });

  it('subtracts credit limits from the net worth and its trend when the setting is on', async () => {
    const card = await createAccount(alice, {
      name: 'Card',
      category: 'credit-card',
      initialBalance: '1200',
      creditLimit: '1000',
    });
    // No limit, so it keeps its balance.
    const wallet = await createAccount(alice, { name: 'Wallet', initialBalance: '100' });
    await post(alice, income(wallet.id, '50', '2026-02-10T12:00:00.000Z'));
    await post(alice, expense(card.id, '100', '2026-03-05T12:00:00.000Z'));
    const trend = async () => (await overview(alice, '?month=2026-03&months=3')).netWorthTrend;

    const off = await overview(alice, '?month=2026-03&months=3');
    expect(off.netWorth).toBe('1250');

    await alice.json('/api/settings', { method: 'PATCH', body: { includeCreditLimitInStats: true } });
    const on = await overview(alice, '?month=2026-03&months=3');
    // 1100 on the card less its 1000 limit, plus 150 in the wallet.
    expect(on.netWorth).toBe('250');
    // The current limit comes off on every day an account counts; the card has no history before March.
    expect(await trend()).toEqual([
      { month: '2026-01', netWorth: '0' },
      { month: '2026-02', netWorth: '150' },
      { month: '2026-03', netWorth: '250' },
    ]);
    // Income and expense do not move.
    expect(on.totals).toEqual(off.totals);
  });

  it('keeps every user to their own data and validates the query', async () => {
    const account = await createAccount(alice);
    await post(alice, expense(account.id, '10'));
    expect((await overview(bob, '?month=2026-01')).totals.expense).toBe('0');
    expect((await overview(bob)).netWorth).toBe('0');
    expect((await alice.json('/api/analytics/overview?month=2026-1')).status).toBe(422);
    expect((await alice.json('/api/analytics/overview?months=0')).status).toBe(422);
    expect((await alice.json('/api/analytics/overview?months=25')).status).toBe(422);
    // Without a month the current one is used and the trend has the default six months.
    expect((await overview(alice)).trend).toHaveLength(6);
  });
});

describe('csv export and import', () => {
  const post = (client: Client, body: Record<string, unknown>) => client.json('/api/transactions', { body });
  const exported = async (client: Client, query = '') =>
    (await client.request(`/api/export/transactions.csv${query}`)).text();
  const importCsv = (client: Client, csv: string, dryRun = false) =>
    client.json('/api/import/transactions', { body: { csv, dryRun } });
  const balance = async (client: Client, id: string) =>
    (await client.json<{ currentBalance: string }>(`/api/accounts/${id}`)).body.currentBalance;
  const HEADER = 'date,account,type,amount,category,note';

  it('exports real transactions newest first, guarding formulas and leaving out transfers and the trash', async () => {
    const account = await createAccount(alice, { initialBalance: '500' });
    const other = await createAccount(alice, { name: 'Other' });
    const payee = (await alice.json('/api/payees', { body: { name: 'Shop' } })).body;
    const tag = (await alice.json('/api/tags', { body: { name: 'Trip' } })).body;
    const first = (await post(alice, { ...expense(account.id, '5'), note: '=HYPERLINK("x")' })).body;
    await alice.json(`/api/transactions/${first.id}/payee`, { method: 'PUT', body: { payeeId: payee.id } });
    await alice.json(`/api/transactions/${first.id}/tags`, { method: 'PUT', body: { tagIds: [tag.id] } });
    await post(alice, { ...expense(account.id, '7.5', '2026-01-11T12:00:00.000Z'), note: 'a, "b"' });
    const trashed = (await post(alice, expense(account.id, '1', '2026-01-12T12:00:00.000Z'))).body;
    await alice.json(`/api/transactions/${trashed.id}/trash`, { method: 'POST' });
    await alice.json('/api/transfers', {
      body: {
        fromAccountId: account.id,
        toAccountId: other.id,
        fromAmount: '9',
        toAmount: '9',
        refAmount: '9',
        time: '2026-01-13T12:00:00.000Z',
      },
    });
    await post(bob, expense((await createAccount(bob)).id, '99'));

    const res = await alice.request('/api/export/transactions.csv');
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('transactions.csv');
    expect(await res.text()).toBe(
      [
        'date,account,type,amount,currency,category,payee,tags,note',
        '2026-01-11T12:00:00.000Z,Wallet,expense,7.5,USD,,,,"a, ""b"""',
        // The note starts with `=`, so it is guarded with an apostrophe and then quoted for its inner quotes.
        '2026-01-10T12:00:00.000Z,Wallet,expense,5,USD,,Shop,Trip,"\'=HYPERLINK(""x"")"',
        '',
      ].join('\r\n'),
    );
    expect(await exported(alice, '?from=2026-01-11T00:00:00.000Z')).not.toContain('2026-01-10');
    expect((await alice.request('/api/export/transactions.csv?from=nope')).status).toBe(422);
  });

  it('imports rows, moves the balance, and the batch can be undone and is private', async () => {
    const account = await createAccount(alice, { initialBalance: '100' });
    const food = (await alice.json('/api/categories', { body: { name: 'Food', color: '#ff0000' } })).body;
    const csv = [
      'Date,Account,Type,Amount,Category,Note,Ignored',
      `2026-01-10,wallet,Expense,12.50,food,Lunch,x`,
      '2026-01-11T08:30:00.000Z,Wallet,income,40,,"Refund, partly",y',
      '',
    ].join('\r\n');

    const preview = await importCsv(alice, csv, true);
    expect(preview.body).toMatchObject({ rows: 2, imported: 0, batchId: null, newPayees: 0, newTags: 0 });
    expect(await balance(alice, account.id)).toBe('100');

    const done = await importCsv(alice, csv);
    expect(done.status).toBe(201);
    expect(done.body).toMatchObject({ rows: 2, imported: 2 });
    expect(await balance(alice, account.id)).toBe('127.5');
    const items = (
      await alice.json<{ items: { note: string; categoryId: string | null; time: string }[] }>('/api/transactions')
    ).body.items;
    expect(items.map((i) => [i.note, i.categoryId, i.time])).toEqual([
      ['Refund, partly', null, '2026-01-11T08:30:00.000Z'],
      ['Lunch', food.id, '2026-01-10T12:00:00.000Z'],
    ]);

    const batches = (await alice.json<{ id: string; rowCount: number; active: number }[]>('/api/import/batches')).body;
    expect(batches).toMatchObject([{ id: done.body.batchId, rowCount: 2, active: 2 }]);
    expect((await bob.json<unknown[]>('/api/import/batches')).body).toEqual([]);
    expect((await bob.json(`/api/import/batches/${done.body.batchId}/undo`, { method: 'POST' })).status).toBe(404);

    expect((await alice.json(`/api/import/batches/${done.body.batchId}/undo`, { method: 'POST' })).body).toEqual({
      trashed: 2,
    });
    expect(await balance(alice, account.id)).toBe('100');
    expect((await alice.json(`/api/import/batches/${done.body.batchId}/undo`, { method: 'POST' })).body).toEqual({
      trashed: 0,
    });
    expect((await alice.json<{ active: number }[]>('/api/import/batches')).body[0]!.active).toBe(0);
  });

  it('refuses the whole file and names every bad row', async () => {
    const account = await createAccount(alice, { initialBalance: '100' });
    await createAccount(alice, { name: 'Twin' });
    await createAccount(alice, { name: 'Twin' });
    await createAccount(alice, { name: 'Euro', currencyCode: 'EUR' });
    const csv = [
      HEADER + ',currency',
      '2026-01-10,Wallet,expense,5,,ok,',
      'tomorrow,Wallet,expense,5,,,',
      '2026-02-30,Wallet,expense,5,,,',
      '2026-01-10,Wallet,transfer,5,,,',
      '2026-01-10,Wallet,expense,5,,,',
      '2026-01-10,Wallet,expense,-5,,,',
      '2026-01-10,Wallet,expense,5,00,,',
      '2026-01-10,Nowhere,expense,5,,,',
      '2026-01-10,Twin,expense,5,,,',
      '2026-01-10,Wallet,expense,5,Missing,,',
      '2026-01-10,Wallet,expense,5,,,EUR',
      '',
    ].join('\n');
    const res = await importCsv(alice, csv);
    expect(res.status).toBe(422);
    expect(res.body.error).toBe('invalid_csv');
    expect(res.body.problems.map((p: { row: number }) => p.row)).toEqual([3, 4, 5, 7, 8, 9, 10, 11, 12]);
    expect(res.body.problems.find((p: { row: number }) => p.row === 10).message).toContain('more than one');
    expect(res.body.problems.find((p: { row: number }) => p.row === 12).message).toContain('currency EUR');
    expect(await balance(alice, account.id)).toBe('100');
    expect((await alice.json<{ items: unknown[] }>('/api/transactions')).body.items).toEqual([]);
  });

  it('refuses a file without the needed columns, an open quote, too many rows and an unknown exchange rate', async () => {
    await createAccount(alice, { currencyCode: 'PLN' });
    const missing = await importCsv(alice, 'date,account\n2026-01-01,Wallet\n');
    expect(missing.body.problems[0].message).toBe('missing columns: type, amount');
    expect((await importCsv(alice, `${HEADER}\n2026-01-10,"Wallet,expense,5,,\n`)).body.problems[0].message).toContain(
      'unterminated',
    );
    const many = [HEADER, ...Array.from({ length: 501 }, () => '2026-01-10,Wallet,expense,1,,')].join('\n');
    expect((await importCsv(alice, many)).body.problems[0].message).toContain('at most 500 rows');
    expect((await alice.json('/api/import/transactions', { body: { csv: 'x'.repeat(1_000_001) } })).status).toBe(422);
    expect((await importCsv(alice, `${HEADER}\n`)).body).toMatchObject({ rows: 0, imported: 0, batchId: null });
  });

  it('reads columns by a mapping, reports the headers and refuses a mapped column that is not in the file', async () => {
    const account = await createAccount(alice, { initialBalance: '0' });
    const csv = ['Day,Wallet name,Kind,Sum,Memo', '2026-01-10,Wallet,expense,5,Lunch', ''].join('\n');
    const withMapping = (mapping: Record<string, string>, dryRun = false) =>
      alice.json('/api/import/transactions', { body: { csv, dryRun, mapping } });

    const unmapped = await importCsv(alice, csv, true);
    expect(unmapped.status).toBe(422);
    expect(unmapped.body.headers).toEqual(['Day', 'Wallet name', 'Kind', 'Sum', 'Memo']);
    expect(unmapped.body.problems[0].message).toBe('missing columns: date, account, type, amount');

    const mapping = { date: 'Day', account: 'Wallet name', type: 'Kind', amount: 'Sum', note: 'Memo' };
    const preview = await withMapping(mapping, true);
    expect(preview.body).toMatchObject({ rows: 1, mapping });
    expect((await withMapping({ ...mapping, amount: 'Nope' }, true)).body.problems[0].message).toBe(
      'no column for: amount',
    );

    expect((await withMapping(mapping)).status).toBe(201);
    expect(await balance(alice, account.id)).toBe('-5');
    expect((await alice.json<{ items: { note: string }[] }>('/api/transactions')).body.items[0]!.note).toBe('Lunch');
  });

  it('applies payees (by name or alias) and tags, creating the missing ones once, and undo keeps working', async () => {
    await createAccount(alice, { initialBalance: '0' });
    const shop = (await alice.json('/api/payees', { body: { name: 'Shop' } })).body;
    await alice.json(`/api/payees/${shop.id}/aliases`, { method: 'PUT', body: { aliases: ['SHOP SA'] } });
    const trip = (await alice.json('/api/tags', { body: { name: 'Trip' } })).body;
    const csv = [
      'date,account,type,amount,payee,tags',
      '2026-01-10,Wallet,expense,1,shop,trip; Fun',
      '2026-01-11,Wallet,expense,2,SHOP SA,',
      '2026-01-12,Wallet,expense,3,Cafe,fun;Cafe ; Fun',
      '2026-01-13,Wallet,expense,4,CAFE,',
      '',
    ].join('\n');

    expect((await importCsv(alice, csv, true)).body).toMatchObject({ rows: 4, newPayees: 1, newTags: 2 });
    expect((await alice.json<unknown[]>('/api/payees')).body).toHaveLength(1);

    const done = await importCsv(alice, csv);
    expect(done.status).toBe(201);
    const payees = (await alice.json<{ id: string; name: string }[]>('/api/payees')).body;
    const tags = (await alice.json<{ id: string; name: string }[]>('/api/tags')).body;
    expect(payees.map((p) => p.name).sort()).toEqual(['Cafe', 'Shop']);
    expect(tags.map((t) => t.name).sort()).toEqual(['Cafe', 'Fun', 'Trip']);

    const items = (
      await alice.json<{ items: { amount: string; payeeId: string | null; tagIds: string[] }[] }>('/api/transactions')
    ).body.items;
    const byAmount = new Map(items.map((i) => [i.amount, i]));
    const cafe = payees.find((p) => p.name === 'Cafe')!.id;
    const tagId = (name: string) => tags.find((t) => t.name === name)!.id;
    expect(byAmount.get('1')).toMatchObject({ payeeId: shop.id });
    expect(byAmount.get('1')!.tagIds.sort()).toEqual([trip.id, tagId('Fun')].sort());
    expect(byAmount.get('2')).toMatchObject({ payeeId: shop.id, tagIds: [] });
    expect(byAmount.get('3')!.payeeId).toBe(cafe);
    expect(byAmount.get('3')!.tagIds.sort()).toEqual([tagId('Cafe'), tagId('Fun')].sort());
    expect(byAmount.get('4')!.payeeId).toBe(cafe);

    const batchId = (done.body as { batchId: string }).batchId;
    expect((await alice.json(`/api/import/batches/${batchId}/undo`, { method: 'POST' })).body).toEqual({ trashed: 4 });
  });

  it("round-trips an export into another user's account of the same name", async () => {
    const mine = await createAccount(alice, { initialBalance: '0' });
    const theirs = await createAccount(bob, { initialBalance: '0' });
    await post(alice, { ...expense(mine.id, '12.34'), note: '=1+1' });
    await post(alice, { ...expense(mine.id, '3', '2026-01-11T12:00:00.000Z'), note: "'-5" });
    const csv = await exported(alice);

    expect((await importCsv(bob, csv)).body).toMatchObject({ imported: 2 });
    expect(await balance(bob, theirs.id)).toBe('-15.34');
    const notes = (await bob.json<{ items: { note: string }[] }>('/api/transactions')).body.items.map((i) => i.note);
    expect(notes).toEqual(["'-5", '=1+1']);
  });
});

describe('transaction splits', () => {
  const category = async (client: Client, name: string) =>
    (await client.json('/api/categories', { body: { name, color: '#ff0000' } })).body;
  const put = (client: Client, id: string, splits: unknown[]) =>
    client.json(`/api/transactions/${id}/splits`, { method: 'PUT', body: { splits } });
  const post = (client: Client, body: Record<string, unknown>) => client.json('/api/transactions', { body });

  it('stores splits that add up to the amount, lists them and clears them with an empty list', async () => {
    const account = await createAccount(alice);
    const food = await category(alice, 'Food');
    const home = await category(alice, 'Home');
    const tx = (await post(alice, expense(account.id, '100'))).body;

    const saved = await put(alice, tx.id, [
      { categoryId: food.id, amount: '60.5', note: 'groceries' },
      { categoryId: home.id, amount: '39.5' },
    ]);
    expect(saved.status).toBe(200);
    expect(saved.body.splits).toMatchObject([
      { categoryId: food.id, amount: '60.5', note: 'groceries' },
      { categoryId: home.id, amount: '39.5', note: null },
    ]);

    const list = (await alice.json<{ items: { id: string; splits: unknown[] }[] }>('/api/transactions')).body.items;
    expect(list[0]!.splits).toHaveLength(2);
    // Replacing is a whole-list operation; an empty list removes the splits.
    expect((await put(alice, tx.id, [])).body).toEqual({ splits: [] });
    expect((await alice.json<{ items: { splits: unknown[] }[] }>('/api/transactions')).body.items[0]!.splits).toEqual(
      [],
    );
  });

  it('refuses a wrong total, a single part, a non-positive part, a transfer and foreign data', async () => {
    const account = await createAccount(alice);
    const other = await createAccount(alice, { name: 'Other', initialBalance: '0' });
    const food = await category(alice, 'Food');
    const theirs = await category(bob, 'Theirs');
    const tx = (await post(alice, expense(account.id, '10'))).body;

    const mismatch = await put(alice, tx.id, [{ amount: '4' }, { amount: '5.99' }]);
    expect(mismatch.status).toBe(422);
    expect(mismatch.body).toMatchObject({ error: 'splits_total_mismatch', expected: '10', actual: '9.99' });
    expect((await put(alice, tx.id, [{ amount: '10' }])).status).toBe(422);
    expect((await put(alice, tx.id, [{ amount: '12' }, { amount: '-2' }])).status).toBe(422);
    expect((await put(alice, tx.id, [{ amount: '5', categoryId: theirs.id }, { amount: '5' }])).status).toBe(404);
    expect((await put(bob, tx.id, [{ amount: '5' }, { amount: '5' }])).status).toBe(404);

    const transfer = (
      await alice.json('/api/transfers', {
        body: {
          fromAccountId: account.id,
          toAccountId: other.id,
          fromAmount: '5',
          toAmount: '5',
          refAmount: '5',
          time: '2026-01-10T12:00:00.000Z',
        },
      })
    ).body;
    const [leg] = (
      await alice.json<{ items: { id: string; transferId: string | null }[] }>('/api/transactions')
    ).body.items.filter((row) => row.transferId === transfer.transferId);
    const refused = await put(alice, leg!.id, [{ amount: '2.5', categoryId: food.id }, { amount: '2.5' }]);
    expect(refused.body).toEqual({ error: 'transfer_not_splittable' });
  });

  it('keeps the amount fixed while splits exist and deletes them with the transaction', async () => {
    const account = await createAccount(alice);
    const tx = (await post(alice, expense(account.id, '10'))).body;
    await put(alice, tx.id, [{ amount: '4' }, { amount: '6' }]);

    const blocked = await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { amount: '12' } });
    expect(blocked).toMatchObject({ status: 409, body: { error: 'transaction_has_splits' } });
    expect((await alice.json(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { note: 'ok' } })).status).toBe(
      200,
    );

    await alice.json(`/api/transactions/${tx.id}/trash`, { method: 'POST' });
    expect((await alice.json('/api/transactions/bulk-delete', { body: { ids: [tx.id] } })).status).toBe(200);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM transaction_splits').first<{ n: number }>();
    expect(left!.n).toBe(0);
  });

  it('matches the category filter through the categories of the splits', async () => {
    const account = await createAccount(alice);
    const food = await category(alice, 'Food');
    const home = await category(alice, 'Home');
    const split = (await post(alice, { ...expense(account.id, '10'), note: 'split' })).body;
    await post(alice, { ...expense(account.id, '3'), note: 'plain', categoryId: home.id });
    await put(alice, split.id, [
      { amount: '4', categoryId: food.id },
      { amount: '6', categoryId: home.id },
    ]);
    const notes = async (id: string) =>
      (await alice.json<{ items: { note: string }[] }>(`/api/transactions?categoryId=${id}`)).body.items.map(
        (t) => t.note,
      );
    expect(await notes(food.id)).toEqual(['split']);
    expect((await notes(home.id)).sort()).toEqual(['plain', 'split']);
  });

  it('counts a split transaction by its splits in analytics and budget, sharing the base amount exactly', async () => {
    const account = await createAccount(alice, { initialBalance: '100' });
    const food = await category(alice, 'Food');
    const home = await category(alice, 'Home');
    // 3 parts of 1/3 each: the base amount 10.00 must still add up to 10.00 after rounding.
    const tx = (await post(alice, { ...expense(account.id, '30', '2026-03-05T12:00:00.000Z'), refAmount: '10' })).body;
    await put(alice, tx.id, [
      { amount: '10', categoryId: food.id },
      { amount: '10', categoryId: home.id },
      { amount: '10', categoryId: food.id },
    ]);
    const march = (await alice.json('/api/analytics/overview?month=2026-03&months=1')).body;
    expect(march.totals.expense).toBe('10');
    expect(march.byCategory).toEqual([
      { categoryId: food.id, amount: '6.67' },
      { categoryId: home.id, amount: '3.33' },
    ]);

    const line = (await alice.json('/api/budget/lines', { body: { name: 'Food', categoryIds: [food.id] } })).body;
    const budget = (await alice.json('/api/budget?month=2026-03')).body;
    expect(budget.lines.find((l: { id: string }) => l.id === line.id).spent).toBe('6.67');
    expect(budget.unbudgeted).toBe('3.33');
  });
});

describe('backup and account deletion', () => {
  const post = (client: Client, body: Record<string, unknown>) => client.json('/api/transactions', { body });

  async function fill(client: Client, note: string) {
    const account = await createAccount(client, { name: `Wallet ${note}` });
    const food = (await client.json('/api/categories', { body: { name: `Food ${note}`, color: '#ff0000' } })).body;
    const tx = (await post(client, { ...expense(account.id, '10'), note, categoryId: food.id })).body;
    await client.json(`/api/transactions/${tx.id}/splits`, {
      method: 'PUT',
      body: { splits: [{ amount: '4', categoryId: food.id }, { amount: '6' }] },
    });
    const tag = (await client.json('/api/tags', { body: { name: `tag ${note}`, color: '#00ff00' } })).body;
    await client.json(`/api/transactions/${tx.id}/tags`, { method: 'PUT', body: { tagIds: [tag.id] } });
    const shop = (await client.json('/api/payees', { body: { name: `Shop ${note}`, aliases: [`s-${note}`] } })).body;
    await client.json('/api/transaction-templates', {
      body: {
        name: `Template ${note}`,
        type: 'expense',
        accountId: account.id,
        amount: '4.5',
        categoryId: food.id,
        payeeId: shop.id,
        note,
        tagIds: [tag.id],
      },
    });
    await client.json('/api/transaction-automations', {
      body: {
        name: `Automation ${note}`,
        conditions: { match: 'all', items: [{ field: 'note', operator: 'contains_any', value: [note] }] },
        actions: [
          { type: 'set_category', categoryId: food.id },
          { type: 'add_tags', tagIds: [tag.id] },
          { type: 'set_payee', payeeId: shop.id },
        ],
      },
    });
    const budgetGroup = (await client.json('/api/budget/groups', { body: { name: `Group ${note}` } })).body;
    const line = (
      await client.json('/api/budget/lines', {
        body: { name: `Line ${note}`, categoryIds: [food.id], groupId: budgetGroup.id },
      })
    ).body;
    await client.json(`/api/budget/lines/${line.id}/assignments/2026-01`, { method: 'PUT', body: { amount: '50' } });
    await client.json('/api/budget/notes/2026-01', { method: 'PUT', body: { note: `Month ${note}` } });
    await client.json(`/api/budget/lines/${line.id}/notes/2026-01`, { method: 'PUT', body: { note: `Line ${note}` } });
    await client.json('/api/goals', { body: { name: `Goal ${note}`, currencyCode: 'USD', targetAmount: '100' } });
    const auto = (
      await client.json('/api/trackers', { body: { name: `Auto ${note}`, autoAdd: true, categoryIds: [food.id] } })
    ).body;
    await client.json(`/api/trackers/${auto.id}/remove`, { body: { transactionIds: [tx.id] } });
    const picked = (
      await client.json('/api/trackers', {
        body: { name: `Picked ${note}`, limit: { amount: '20', currencyCode: 'EUR' }, startDate: '2026-01-01' },
      })
    ).body;
    await client.json(`/api/trackers/${picked.id}/add`, { body: { transactionIds: [tx.id] } });
  }

  it('exports only the caller’s data as a downloadable JSON backup', async () => {
    await fill(alice, 'a');
    await fill(bob, 'b');
    const dashboardLayout = { order: ['cash-flow', 'net-worth'], hidden: ['budget'] };
    await alice.json('/api/settings/preferences', {
      method: 'PATCH',
      body: { watchedCategoryIds: ['c-a'], dashboardLayout },
    });
    const res = await alice.request('/api/export/backup.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="money-tracker-backup-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    const backup = (await res.json()) as any;
    expect(backup).toMatchObject({ format: 'money-tracker-backup', version: 1 });
    const { data } = backup;
    expect(data.accounts.map((a: any) => a.name)).toEqual(['Wallet a']);
    expect(data.transactions.map((t: any) => t.note)).toEqual(['a']);
    expect(data.transactions[0].amount).toBe('10');
    expect(data.transactionSplits).toHaveLength(2);
    expect(data.transactionTags).toHaveLength(1);
    expect(data.transactionTemplates.map((t: any) => [t.name, t.amount])).toEqual([['Template a', '4.5']]);
    expect(data.transactionTemplateTags).toHaveLength(1);
    expect(data.transactionAutomations.map((a: any) => [a.name, a.position, a.matchCount])).toEqual([
      ['Automation a', 0, 0],
    ]);
    expect(JSON.parse(data.transactionAutomations[0].actions)).toHaveLength(3);
    expect(data.payeeAliases.map((p: any) => p.alias)).toEqual(['s-a']);
    expect(data.budgetLines.map((l: any) => l.name)).toEqual(['Line a']);
    expect(data.budgetAssignments).toHaveLength(1);
    expect(data.goals.map((g: any) => g.name)).toEqual(['Goal a']);
    expect(data.trackers.map((t: any) => [t.name, t.autoAdd, t.limitAmount, t.limitCurrencyCode]).sort()).toEqual([
      ['Auto a', true, null, null],
      ['Picked a', false, '20', 'EUR'],
    ]);
    expect(data.trackerCategories).toHaveLength(1);
    expect(data.trackerTransactions.map((t: any) => t.excluded).sort()).toEqual([false, true]);
    expect(data.settings.preferences).toEqual({ watchedCategoryIds: ['c-a'], dashboardLayout });
    expect((await SELF.fetch('https://api.example.com/api/export/backup.json')).status).toBe(401);
  }, 20_000);

  it('deletes the user and all their data only when the email is repeated, leaving other users alone', async () => {
    await fill(alice, 'a');
    await fill(bob, 'b');

    const wrong = await alice.json('/api/account/delete', { body: { confirmEmail: 'bob@example.com' } });
    expect(wrong).toMatchObject({ status: 422, body: { error: 'email_mismatch' } });
    expect((await alice.json('/api/accounts')).body).toHaveLength(1);

    expect((await alice.json('/api/account/delete', { body: { confirmEmail: ' Alice@Example.com ' } })).status).toBe(
      204,
    );
    // The session ended with the user.
    expect((await alice.json('/api/accounts')).status).toBe(401);

    const count = async (sql: string, ...binds: unknown[]) =>
      (await env.DB.prepare(sql)
        .bind(...binds)
        .first<{ n: number }>())!.n;
    for (const table of [
      'accounts',
      'transactions',
      'transaction_splits',
      'tags',
      'transaction_templates',
      'transaction_automations',
      'payees',
      'payee_aliases',
      'categories',
      'budget_lines',
      'goals',
      'trackers',
    ]) {
      expect(await count(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, alice.userId), table).toBe(0);
    }
    expect(await count('SELECT COUNT(*) AS n FROM user WHERE id = ?', alice.userId)).toBe(0);

    // Child tables have no user column: what is left in them is exactly bob's.
    const bobs = ((await (await bob.request('/api/export/backup.json')).json()) as any).data;
    for (const [table, rows] of [
      ['balances', bobs.balances],
      ['transaction_tags', bobs.transactionTags],
      ['transaction_template_tags', bobs.transactionTemplateTags],
      ['budget_assignments', bobs.budgetAssignments],
      ['goal_accounts', bobs.goalAccounts],
      ['tracker_categories', bobs.trackerCategories],
      ['tracker_transactions', bobs.trackerTransactions],
    ] as const) {
      expect(await count(`SELECT COUNT(*) AS n FROM ${table}`), table).toBe(rows.length);
    }
    expect((await bob.json('/api/accounts')).body).toHaveLength(1);
  }, 20_000);

  it('restores a backup into a fresh account and the data reads back the same', async () => {
    await fill(alice, 'a');
    const dashboardLayout = { order: ['cash-flow', 'net-worth'], hidden: ['budget'] };
    await alice.json('/api/settings/preferences', {
      method: 'PATCH',
      body: { watchedCategoryIds: ['c-a'], dashboardLayout },
    });
    const backup = (await (await alice.request('/api/export/backup.json')).json()) as any;
    expect(backup.data.transactionSplits).toHaveLength(2);
    expect(backup.data.transactionTemplates).toHaveLength(1);
    expect(backup.data.transactionTemplateTags).toHaveLength(1);
    expect(backup.data.transactionAutomations).toHaveLength(1);
    expect(backup.data.budgetLineGroups).toHaveLength(1);
    expect(backup.data.budgetLines[0].groupId).toBe(backup.data.budgetLineGroups[0].id);
    expect(backup.data.budgetMonthNotes).toHaveLength(1);
    expect(backup.data.budgetLineNotes).toHaveLength(1);
    expect(backup.data.settings.preferences).toEqual({ watchedCategoryIds: ['c-a'], dashboardLayout });
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });

    const again = await signUp('alice@example.com');
    // A new account is seeded with default categories; the restore replaces them with the backup's.
    expect((await again.json<unknown[]>('/api/categories')).body.length).toBeGreaterThan(1);
    const restored = await again.json('/api/import/backup', { body: backup });
    expect(restored).toMatchObject({ status: 201, body: { restored: true } });

    const after = (await (await again.request('/api/export/backup.json')).json()) as any;
    const strip = (data: Record<string, any>, userId: string) =>
      JSON.parse(JSON.stringify(data).replaceAll(userId, 'USER'));
    expect(strip(after.data, again.userId)).toEqual(strip(backup.data, alice.userId));
    expect((await again.json('/api/settings/preferences')).body).toEqual({
      watchedCategoryIds: ['c-a'],
      dashboardLayout,
      fire: null,
    });
    expect((await again.json<{ name: string }[]>('/api/categories')).body.map((c) => c.name).sort()).toEqual(
      backup.data.categories.map((c: { name: string }) => c.name).sort(),
    );
    // Statistics work on the restored splits.
    const march = (await again.json('/api/analytics/overview?month=2026-01')).body;
    expect(march.totals.expense).toBe('10');
    const january = (await again.json('/api/budget?month=2026-01')).body;
    expect(january.note).toBe('Month a');
    expect(january.lines[0]).toMatchObject({ note: 'Line a', groupId: january.groups[0].id });
  }, 30_000);

  it('restores a backup from before trackers, and drops tracker links to rows the file lacks', async () => {
    await fill(alice, 'a');
    const backup = (await (await alice.request('/api/export/backup.json')).json()) as any;
    const older = { ...backup.data };
    for (const key of ['trackers', 'trackerCategories', 'trackerTransactions']) delete older[key];
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    const again = await signUp('alice@example.com');
    expect((await again.json('/api/import/backup', { body: { ...backup, data: older } })).status).toBe(201);
    expect((await again.json('/api/trackers')).body).toEqual([]);
    await again.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });

    // A link to a tracker, transaction or category the file does not hold is dropped, not a failed restore.
    const tracker = backup.data.trackers[0].id;
    const partial = {
      ...backup.data,
      trackerCategories: [...backup.data.trackerCategories, { trackerId: tracker, categoryId: 'ghost' }],
      trackerTransactions: [
        ...backup.data.trackerTransactions,
        { trackerId: tracker, transactionId: 'ghost', excluded: false },
        { trackerId: 'ghost', transactionId: backup.data.transactions[0].id, excluded: false },
      ],
    };
    const third = await signUp('alice@example.com');
    expect((await third.json('/api/import/backup', { body: { ...backup, data: partial } })).status).toBe(201);
    const after = (await (await third.request('/api/export/backup.json')).json()) as any;
    expect(after.data.trackerCategories).toHaveLength(backup.data.trackerCategories.length);
    expect(after.data.trackerTransactions).toHaveLength(backup.data.trackerTransactions.length);
  }, 30_000);

  it('restores a backup from before groups and notes', async () => {
    await fill(alice, 'a');
    const backup = (await (await alice.request('/api/export/backup.json')).json()) as any;
    const older = { ...backup.data };
    for (const key of ['budgetLineGroups', 'budgetMonthNotes', 'budgetLineNotes']) delete older[key];
    older.budgetLines = older.budgetLines.map((row: Record<string, unknown>) => ({ ...row, groupId: undefined }));
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });

    const again = await signUp('alice@example.com');
    expect((await again.json('/api/import/backup', { body: { ...backup, data: older } })).status).toBe(201);
    const january = (await again.json('/api/budget?month=2026-01')).body;
    expect(january).toMatchObject({ groups: [], note: null });
    expect(january.lines[0]).toMatchObject({ groupId: null, note: null });
  }, 30_000);

  it('drops a backup automation with a corrupt body and clears a corrupt pause reason, so the list still reads', async () => {
    await fill(alice, 'a');
    const backup = (await (await alice.request('/api/export/backup.json')).json()) as any;
    const good = backup.data.transactionAutomations[0];
    const withPause = { ...good, id: 'auto-paused', position: 1, pausedReason: '{"kind":"nope"}' };
    const badConditions = { ...good, id: 'auto-bad-conditions', position: 2, conditions: 'not json' };
    const badActions = { ...good, id: 'auto-bad-actions', position: 3, actions: '[{"type":"unknown"}]' };
    backup.data.transactionAutomations = [good, withPause, badConditions, badActions];
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });

    const again = await signUp('alice@example.com');
    expect((await again.json('/api/import/backup', { body: backup })).status).toBe(201);
    const list = await again.json<{ id: string; pausedReason: unknown }[]>('/api/transaction-automations');
    expect(list.status).toBe(200);
    expect(list.body.map((a) => [a.id, a.pausedReason])).toEqual([
      [good.id, null],
      ['auto-paused', null],
    ]);
  }, 30_000);

  it('refuses a restore into an account with data, a foreign file and a backup whose rows exist elsewhere', async () => {
    await fill(alice, 'a');
    const backup = (await (await alice.request('/api/export/backup.json')).json()) as any;

    // Alice already has data.
    expect((await alice.json('/api/import/backup', { body: backup })).body).toEqual({ error: 'account_not_empty' });

    const empty = await signUp('carol@example.com');
    expect((await empty.json('/api/import/backup', { body: { hello: 'world' } })).status).toBe(422);
    expect((await empty.json('/api/import/backup', { body: { ...backup, version: 99 } })).status).toBe(422);
    // Alice's rows still exist, so their ids collide: nothing is written and carol keeps her default categories.
    const before = (await empty.json<unknown[]>('/api/categories')).body.length;
    expect((await empty.json('/api/import/backup', { body: backup })).body).toEqual({ error: 'restore_conflict' });
    expect((await empty.json<unknown[]>('/api/categories')).body).toHaveLength(before);
    expect((await empty.json<unknown[]>('/api/accounts')).body).toEqual([]);
  }, 30_000);
});
