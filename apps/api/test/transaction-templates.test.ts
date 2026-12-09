import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { AccountDto, TransactionDto, TransactionTemplateDto } from '@mt/shared';

import { fetchWorker, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const createAccount = async (client: Client, body: Record<string, unknown> = {}) =>
  (
    await client.json<AccountDto>('/api/accounts', {
      body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100', ...body },
    })
  ).body.id;
const createCategory = async (client: Client, name = 'Food') =>
  (await client.json<{ id: string }>('/api/categories', { body: { name, color: '#ff0000' } })).body.id;
const createPayee = async (client: Client, name = 'Cafe') =>
  (await client.json<{ id: string }>('/api/payees', { body: { name } })).body.id;
const createTag = async (client: Client, name = 'Work') =>
  (await client.json<{ id: string }>('/api/tags', { body: { name } })).body.id;

const create = (client: Client, body: Record<string, unknown> = {}) =>
  client.json<TransactionTemplateDto & Record<string, unknown>>('/api/transaction-templates', {
    body: { name: 'Coffee run', type: 'expense', ...body },
  });
const made = async (client: Client, body: Record<string, unknown> = {}) => {
  const res = await create(client, body);
  expect(res.status).toBe(201);
  return res.body;
};
const patch = (client: Client, id: string, body: Record<string, unknown>) =>
  client.json<TransactionTemplateDto & Record<string, unknown>>(`/api/transaction-templates/${id}`, {
    method: 'PATCH',
    body,
  });
const remove = (client: Client, id: string) => client.json(`/api/transaction-templates/${id}`, { method: 'DELETE' });
const listed = async (client: Client) =>
  (await client.json<TransactionTemplateDto[]>('/api/transaction-templates')).body;
const count = async (sql: string, ...binds: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...binds)
    .first<{ n: number }>())!.n;

describe('listing and creating', () => {
  it('lists nothing at first, and answers 401 without a session', async () => {
    expect(await listed(alice)).toEqual([]);
    expect((await fetchWorker('https://api.example.com/api/transaction-templates')).status).toBe(401);
  });

  it('creates a template with every field and reads it back, tags included', async () => {
    const accountId = await createAccount(alice);
    const categoryId = await createCategory(alice);
    const payeeId = await createPayee(alice);
    const tagIds = [await createTag(alice, 'Work'), await createTag(alice, 'Home')];

    const res = await create(alice, {
      name: '  Coffee run  ',
      accountId,
      amount: '4.50',
      categoryId,
      payeeId,
      note: 'Morning',
      tagIds,
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Coffee run',
      type: 'expense',
      accountId,
      amount: '4.5',
      categoryId,
      payeeId,
      note: 'Morning',
    });
    expect([...res.body.tagIds].sort()).toEqual([...tagIds].sort());
    expect(res.body.id).toMatch(/^[0-9a-f]{32}$/);
    expect(Date.parse(res.body.createdAt)).not.toBeNaN();
    const [read] = await listed(alice);
    expect({ ...read, tagIds: [...read!.tagIds].sort() }).toEqual({ ...res.body, tagIds: [...tagIds].sort() });
  });

  it('creates a template with only a name and a type, every other field empty', async () => {
    expect((await made(alice, { type: 'income' })).amount).toBeNull();
    expect(await listed(alice)).toEqual([
      expect.objectContaining({
        type: 'income',
        accountId: null,
        amount: null,
        categoryId: null,
        payeeId: null,
        note: null,
        tagIds: [],
      }),
    ]);
  });

  it('lists by name from A to Z', async () => {
    await made(alice, { name: 'Zoo' });
    await made(alice, { name: 'Bakery' });
    await made(alice, { name: 'Market' });

    expect((await listed(alice)).map((t) => t.name)).toEqual(['Bakery', 'Market', 'Zoo']);
  });

  it('stores an amount as typed, normalized, without rounding to the currency decimals', async () => {
    const accountId = await createAccount(alice);

    expect((await made(alice, { name: 'a', accountId, amount: '10.10' })).amount).toBe('10.1');
    expect((await made(alice, { name: 'b', accountId, amount: '0.300000000000000001' })).amount).toBe(
      '0.300000000000000001',
    );
    expect((await create(alice, { name: 'c', accountId, amount: '0.30000000000000000001' })).status).toBe(422);
  });

  it('refuses an amount that is zero, negative, not a decimal, or has no account', async () => {
    const accountId = await createAccount(alice);

    for (const amount of ['0', '0.00', '-1', 'abc', '1e5', '1,5', ''])
      expect((await create(alice, { accountId, amount })).status, amount).toBe(422);
    expect(await create(alice, { amount: '5' })).toMatchObject({
      status: 422,
      body: { error: 'amount_requires_account' },
    });
    expect(await listed(alice)).toEqual([]);
  });

  it('refuses a name that is empty or longer than 100, a bad type, a long note and more than 20 tags', async () => {
    expect((await create(alice, { name: '   ' })).status).toBe(422);
    expect((await create(alice, { name: 'x'.repeat(101) })).status).toBe(422);
    expect((await create(alice, { type: 'transfer' })).status).toBe(422);
    expect((await create(alice, { note: 'x'.repeat(2049) })).status).toBe(422);
    expect((await create(alice, { tagIds: Array.from({ length: 21 }, (_, i) => `t${i}`) })).status).toBe(422);
    expect((await made(alice, { name: 'x'.repeat(100), note: 'x'.repeat(2048) })).name).toHaveLength(100);
  });

  it('answers 404 to every unknown or foreign reference', async () => {
    const mine = { account: await createAccount(alice), tag: await createTag(alice) };
    const theirs = {
      account: await createAccount(bob),
      category: await createCategory(bob),
      payee: await createPayee(bob),
      tag: await createTag(bob),
    };

    for (const body of [
      { accountId: theirs.account },
      { accountId: 'nope' },
      { categoryId: theirs.category },
      { categoryId: 'nope' },
      { payeeId: theirs.payee },
      { payeeId: 'nope' },
      { tagIds: [theirs.tag] },
      { tagIds: [mine.tag, theirs.tag] },
      { tagIds: ['nope'] },
    ]) {
      expect((await create(alice, body)).status, JSON.stringify(body)).toBe(404);
    }
    expect(await listed(alice)).toEqual([]);
  });

  it('refuses an archived account', async () => {
    const accountId = await createAccount(alice);
    await alice.json(`/api/accounts/${accountId}`, { method: 'PATCH', body: { status: 'archived' } });

    expect(await create(alice, { accountId })).toMatchObject({ status: 422, body: { error: 'account_archived' } });
  });

  it('answers 409 to a second template with the same name, and allows the name to another user', async () => {
    await made(alice);

    expect(await create(alice)).toMatchObject({ status: 409, body: { error: 'template_name_taken' } });
    expect((await create(alice, { name: ' Coffee run ' })).status).toBe(409);
    expect((await create(bob)).status).toBe(201);
  });
});

describe('updating', () => {
  it('changes only what is sent, keeps the rest, and replaces tags as a whole', async () => {
    const accountId = await createAccount(alice);
    const categoryId = await createCategory(alice);
    const [work, home] = [await createTag(alice, 'Work'), await createTag(alice, 'Home')];
    const template = await made(alice, { accountId, amount: '4.5', categoryId, note: 'Morning', tagIds: [work] });

    const res = await patch(alice, template.id, { name: 'Tea', tagIds: [home] });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: 'Tea',
      accountId,
      amount: '4.5',
      categoryId,
      note: 'Morning',
      tagIds: [home],
    });
    expect(Date.parse(res.body.updatedAt)).toBeGreaterThanOrEqual(Date.parse(template.updatedAt));
    expect((await patch(alice, template.id, { tagIds: [] })).body.tagIds).toEqual([]);
    expect((await listed(alice))[0]!.tagIds).toEqual([]);
  });

  it('clears a field with null and changes the amount', async () => {
    const accountId = await createAccount(alice);
    const categoryId = await createCategory(alice);
    const template = await made(alice, { accountId, amount: '4.5', categoryId, note: 'Morning' });

    expect(await patch(alice, template.id, { categoryId: null, note: null, amount: '7.250' })).toMatchObject({
      status: 200,
      body: { categoryId: null, note: null, amount: '7.25', accountId },
    });
    expect((await patch(alice, template.id, { amount: null })).body.amount).toBeNull();
  });

  it('refuses an empty body, and a change that leaves an amount without an account', async () => {
    const accountId = await createAccount(alice);
    const withAmount = await made(alice, { accountId, amount: '4.5' });
    const withoutAccount = await made(alice, { name: 'Other' });

    expect((await patch(alice, withAmount.id, {})).status).toBe(422);
    expect(await patch(alice, withAmount.id, { accountId: null })).toMatchObject({
      status: 422,
      body: { error: 'amount_requires_account' },
    });
    expect((await patch(alice, withoutAccount.id, { amount: '3' })).status).toBe(422);
    expect((await patch(alice, withAmount.id, { accountId: null, amount: null })).body).toMatchObject({
      accountId: null,
      amount: null,
    });
    expect((await patch(alice, withAmount.id, { amount: '0' })).status).toBe(422);
  });

  it('answers 404 to a foreign reference and 422 to an archived account', async () => {
    const template = await made(alice);
    const archived = await createAccount(alice, { name: 'Old' });
    await alice.json(`/api/accounts/${archived}`, { method: 'PATCH', body: { status: 'archived' } });

    expect((await patch(alice, template.id, { accountId: await createAccount(bob) })).status).toBe(404);
    expect((await patch(alice, template.id, { tagIds: [await createTag(bob)] })).status).toBe(404);
    expect(await patch(alice, template.id, { accountId: archived })).toMatchObject({
      status: 422,
      body: { error: 'account_archived' },
    });
  });

  it('renames to a free name, keeps its own name, and answers 409 to another template’s name', async () => {
    const coffee = await made(alice);
    await made(alice, { name: 'Tea' });

    expect((await patch(alice, coffee.id, { name: 'Coffee run', note: 'x' })).status).toBe(200);
    expect(await patch(alice, coffee.id, { name: 'Tea' })).toMatchObject({
      status: 409,
      body: { error: 'template_name_taken' },
    });
    expect((await patch(alice, coffee.id, { name: ' Mocha ' })).body.name).toBe('Mocha');
  });

  it('keeps tags unchanged when a failed update names a foreign tag', async () => {
    const work = await createTag(alice);
    const template = await made(alice, { tagIds: [work] });

    expect((await patch(alice, template.id, { name: 'New', tagIds: [await createTag(bob)] })).status).toBe(404);

    expect((await listed(alice))[0]).toMatchObject({ name: 'Coffee run', tagIds: [work] });
  });
});

describe('another user', () => {
  it('cannot read, update or delete a template, and does not see it listed', async () => {
    const template = await made(alice, { accountId: await createAccount(alice), amount: '5' });

    expect((await patch(bob, template.id, { name: 'Mine' })).status).toBe(404);
    expect((await remove(bob, template.id)).status).toBe(404);
    expect(await listed(bob)).toEqual([]);
    expect(await listed(alice)).toEqual([template]);
    expect((await remove(alice, 'unknown')).status).toBe(404);
    expect((await patch(alice, 'unknown', { name: 'x' })).status).toBe(404);
  });
});

describe('deleting', () => {
  it('answers 204 and takes the tag links with it', async () => {
    const template = await made(alice, { tagIds: [await createTag(alice)] });

    expect((await remove(alice, template.id)).status).toBe(204);

    expect(await listed(alice)).toEqual([]);
    expect(await count('SELECT COUNT(*) AS n FROM transaction_template_tags')).toBe(0);
  });

  it('keeps the template when a payee or a tag is deleted, without them', async () => {
    const payeeId = await createPayee(alice);
    const tagId = await createTag(alice);
    const other = await createTag(alice, 'Other');
    const template = await made(alice, { payeeId, tagIds: [tagId, other] });

    await alice.json(`/api/payees/${payeeId}`, { method: 'DELETE' });
    await alice.json(`/api/tags/${tagId}`, { method: 'DELETE' });

    expect((await listed(alice))[0]).toMatchObject({ id: template.id, payeeId: null, tagIds: [other] });
  });

  it('clears the account and the amount together when the account is deleted', async () => {
    const accountId = await createAccount(alice);
    const categoryId = await createCategory(alice);
    const template = await made(alice, { accountId, amount: '4.5', categoryId });

    expect((await alice.json(`/api/accounts/${accountId}`, { method: 'DELETE' })).status).toBe(204);

    expect((await listed(alice))[0]).toMatchObject({ id: template.id, accountId: null, amount: null, categoryId });
    expect(await count('SELECT COUNT(*) AS n FROM transaction_templates WHERE amount IS NOT NULL')).toBe(0);
  });

  it('leaves another user’s templates alone when an account is deleted', async () => {
    const mine = await createAccount(alice);
    await made(bob, { accountId: await createAccount(bob), amount: '3' });

    await alice.json(`/api/accounts/${mine}`, { method: 'DELETE' });

    expect((await listed(bob))[0]).toMatchObject({ amount: '3' });
  });
});

describe('deleting a category', () => {
  const del = (client: Client, id: string, query = '') =>
    client.json(`/api/categories/${id}${query}`, { method: 'DELETE' });

  it('re-points its templates to the replacement, together with its transactions', async () => {
    const accountId = await createAccount(alice);
    const food = await createCategory(alice, 'Food');
    const eating = await createCategory(alice, 'Eating');
    const template = await made(alice, { accountId, categoryId: food });
    const other = await made(alice, { name: 'Elsewhere', categoryId: eating });
    await alice.json('/api/transactions', {
      body: {
        accountId,
        type: 'expense',
        amount: '5',
        refAmount: '5',
        time: '2026-01-10T12:00:00.000Z',
        categoryId: food,
      },
    });

    expect((await del(alice, food, `?replaceWith=${eating}`)).status).toBe(204);

    const byId = Object.fromEntries((await listed(alice)).map((t) => [t.id, t.categoryId]));
    expect(byId).toEqual({ [template.id]: eating, [other.id]: eating });
  });

  it('clears the category of its templates with replaceWith none', async () => {
    const food = await createCategory(alice, 'Food');
    const template = await made(alice, { categoryId: food });
    const accountId = await createAccount(alice);
    await alice.json('/api/transactions', {
      body: {
        accountId,
        type: 'expense',
        amount: '5',
        refAmount: '5',
        time: '2026-01-10T12:00:00.000Z',
        categoryId: food,
      },
    });

    expect((await del(alice, food, '?replaceWith=none')).status).toBe(204);

    expect((await listed(alice))[0]).toMatchObject({ id: template.id, categoryId: null });
  });

  it('clears the category of its templates when it has no transactions', async () => {
    const food = await createCategory(alice, 'Food');
    const template = await made(alice, { categoryId: food });
    const mineElsewhere = await made(bob, { categoryId: await createCategory(bob, 'Food') });

    expect((await del(alice, food)).status).toBe(204);

    expect((await listed(alice))[0]).toMatchObject({ id: template.id, categoryId: null });
    expect((await listed(bob))[0]).toMatchObject({ id: mineElsewhere.id });
    expect((await listed(bob))[0]!.categoryId).not.toBeNull();
  });
});

describe('past transactions', () => {
  it('are untouched when the template they were made from is renamed, changed or deleted', async () => {
    const accountId = await createAccount(alice);
    const categoryId = await createCategory(alice);
    const template = await made(alice, { accountId, amount: '12.5', categoryId, note: 'Lunch' });
    const created = await alice.json<TransactionDto>('/api/transactions', {
      body: {
        accountId,
        type: 'expense',
        amount: template.amount,
        refAmount: template.amount,
        categoryId,
        note: template.note,
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    expect(created.status).toBe(201);
    const snapshot = async () => ({
      transactions: (await alice.json<{ items: TransactionDto[] }>('/api/transactions')).body.items,
      accounts: (await alice.json<AccountDto[]>('/api/accounts')).body,
    });
    const before = await snapshot();
    expect(before.accounts[0]).toMatchObject({ currentBalance: '87.5' });

    await patch(alice, template.id, { name: 'Renamed', amount: '99', note: 'Changed', categoryId: null });
    expect(await snapshot()).toEqual(before);
    expect((await remove(alice, template.id)).status).toBe(204);

    expect(await snapshot()).toEqual(before);
    expect(before.transactions[0]).toMatchObject({ amount: '12.5', refAmount: '12.5', categoryId, note: 'Lunch' });
  });
});
