import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountDto, TransactionAutomationDto, TransactionDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { fetchWorker, finishChange, resetDatabase, signUp, type Client } from './helpers';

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
  ).body;
const createCategory = async (client: Client, name = 'Fuel') =>
  (await client.json<{ id: string }>('/api/categories', { body: { name, color: '#ff0000' } })).body.id;
const createPayee = async (client: Client, name = 'Shell') =>
  (await client.json<{ id: string }>('/api/payees', { body: { name } })).body.id;
const createTag = async (client: Client, name = 'Car') =>
  (await client.json<{ id: string }>('/api/tags', { body: { name } })).body.id;

const spend = (accountId: string, extra: Record<string, unknown> = {}) => ({
  accountId,
  type: 'expense',
  amount: '30',
  time: '2026-01-10T12:00:00.000Z',
  ...extra,
});
const post = (client: Client, body: Record<string, unknown>) =>
  client.json<TransactionDto>('/api/transactions', { body });

const noteContains = (...keywords: string[]) => ({
  match: 'all' as const,
  items: [{ field: 'note', operator: 'contains_any', value: keywords }],
});

interface Seeded {
  userId: string;
  name?: string;
  position?: number;
  isEnabled?: boolean;
  conditions?: unknown;
  actions?: unknown;
}
/** Writes an automation straight to D1: these tests are about when the ledger applies one, not about the CRUD. */
async function seed(o: Seeded): Promise<string> {
  const id = crypto.randomUUID().replaceAll('-', '');
  await env.DB.prepare(
    `INSERT INTO transaction_automations (id, user_id, name, is_enabled, position, conditions, actions)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      o.userId,
      o.name ?? 'Automation',
      o.isEnabled === false ? 0 : 1,
      o.position ?? 0,
      JSON.stringify(o.conditions ?? noteContains('fuel')),
      JSON.stringify(o.actions ?? [{ type: 'exclude_from_stats' }]),
    )
    .run();
  return id;
}
const stored = (id: string) =>
  env.DB.prepare(
    'SELECT is_enabled AS enabled, match_count AS matchCount, last_matched_at AS lastMatchedAt, paused_reason AS paused FROM transaction_automations WHERE id = ?',
  )
    .bind(id)
    .first<{ enabled: number; matchCount: number; lastMatchedAt: number | null; paused: string | null }>();

describe('POST /transactions', () => {
  it('applies the first matching automation to a row that asks for it, and to no other', async () => {
    const account = await createAccount(alice);
    const category = await createCategory(alice);
    const payee = await createPayee(alice);
    const tag = await createTag(alice);
    const id = await seed({
      userId: alice.userId,
      actions: [
        { type: 'set_category', categoryId: category },
        { type: 'add_tags', tagIds: [tag] },
        { type: 'set_payee', payeeId: payee },
        { type: 'set_note', mode: 'append', value: 'checked' },
        { type: 'exclude_from_stats' },
      ],
    });

    const plain = await post(alice, spend(account.id, { note: 'Fuel' }));
    expect(plain.body).toMatchObject({
      categoryId: null,
      payeeId: null,
      tagIds: [],
      note: 'Fuel',
      excludeFromStats: false,
    });
    expect(await stored(id)).toMatchObject({ matchCount: 0, lastMatchedAt: null });

    const applied = await post(alice, spend(account.id, { note: 'Fuel', applyAutomations: true }));
    expect(applied.status).toBe(201);
    expect(applied.body).toMatchObject({
      categoryId: category,
      payeeId: payee,
      tagIds: [tag],
      note: 'Fuel checked',
      excludeFromStats: true,
    });

    const unmatched = await post(alice, spend(account.id, { note: 'Rent', applyAutomations: true }));
    expect(unmatched.body).toMatchObject({ categoryId: null, excludeFromStats: false });
  });

  it('counts each firing and records when it last happened', async () => {
    const account = await createAccount(alice);
    const id = await seed({ userId: alice.userId });
    const before = Date.now();

    await post(alice, spend(account.id, { note: 'fuel', applyAutomations: true }));
    await post(alice, spend(account.id, { note: 'fuel', applyAutomations: true }));
    await post(alice, spend(account.id, { note: 'rent', applyAutomations: true }));

    const row = await stored(id);
    expect(row!.matchCount).toBe(2);
    expect(row!.lastMatchedAt).toBeGreaterThanOrEqual(before);
  });

  it('leaves the balance and the base amount as they would be without an automation', async () => {
    const account = await createAccount(alice);
    await seed({ userId: alice.userId, actions: [{ type: 'exclude_from_stats' }] });

    const applied = await post(alice, spend(account.id, { note: 'fuel', applyAutomations: true }));
    const plain = await post(alice, spend(account.id, { note: 'fuel' }));

    expect(applied.body.refAmount).toBe(plain.body.refAmount);
    const balance = (await alice.json<AccountDto>(`/api/accounts/${account.id}`)).body;
    expect(balance.currentBalance).toBe('40');
  });

  it('takes the first automation by position, and skips a disabled one or another user’s', async () => {
    const account = await createAccount(alice);
    const first = await createCategory(alice, 'First');
    const second = await createCategory(alice, 'Second');
    const bobs = await createCategory(bob, 'Bobs');
    const action = (categoryId: string) => [{ type: 'set_category', categoryId }];
    await seed({ userId: alice.userId, position: 2, actions: action(second) });
    await seed({ userId: alice.userId, position: 1, actions: action(first) });
    await seed({ userId: alice.userId, position: 0, isEnabled: false, actions: action(second) });
    await seed({ userId: bob.userId, position: 0, actions: action(bobs) });

    const res = await post(alice, spend(account.id, { note: 'fuel', applyAutomations: true }));
    expect(res.body.categoryId).toBe(first);
  });

  it('pauses a matching automation whose category is gone and applies the next one', async () => {
    const account = await createAccount(alice);
    const category = await createCategory(alice);
    const broken = await seed({
      userId: alice.userId,
      position: 0,
      actions: [{ type: 'set_category', categoryId: 'deleted' }],
    });
    const good = await seed({
      userId: alice.userId,
      position: 1,
      actions: [{ type: 'set_category', categoryId: category }],
    });

    const res = await post(alice, spend(account.id, { note: 'fuel', applyAutomations: true }));

    expect(res.body.categoryId).toBe(category);
    const paused = await stored(broken);
    expect(paused).toMatchObject({ enabled: 0, matchCount: 0 });
    expect(JSON.parse(paused!.paused!)).toMatchObject({
      kind: 'missing_reference',
      refType: 'category',
      refId: 'deleted',
      label: '',
    });
    expect(await stored(good)).toMatchObject({ enabled: 1, matchCount: 1 });
  });

  it('skips a stored body that fails the schema, logs it and still applies the others', async () => {
    const account = await createAccount(alice);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await seed({ userId: alice.userId, position: 0, actions: [{ type: 'teleport' }] });
    await seed({ userId: alice.userId, position: 1 });

    const res = await post(alice, spend(account.id, { note: 'fuel', applyAutomations: true }));

    expect(res.body.excludeFromStats).toBe(true);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('never runs on a planned row, a transfer, a confirmed row or a recorded occurrence', async () => {
    const account = await createAccount(alice);
    const other = await createAccount(alice, { name: 'Other' });
    const id = await seed({ userId: alice.userId });

    const planned = await post(alice, spend(account.id, { note: 'fuel', isPlanned: true, applyAutomations: true }));
    expect(planned.body.excludeFromStats).toBe(false);
    const confirmed = await alice.json<TransactionDto>(`/api/transactions/${planned.body.id}`, {
      method: 'PATCH',
      body: { isPlanned: false },
    });
    expect(confirmed.body).toMatchObject({ isPlanned: false, excludeFromStats: false });

    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: account.id,
        toAccountId: other.id,
        fromAmount: '5',
        toAmount: '5',
        refAmount: '5',
        time: '2026-01-11T12:00:00.000Z',
        note: 'fuel',
      },
    });
    expect(transfer.status).toBe(201);

    const rule = await alice.json<{ id: string }>('/api/recurring', {
      body: {
        name: 'Fuel card',
        accountId: account.id,
        type: 'expense',
        amount: '40',
        unit: 'month',
        startDate: '2026-01-31',
        note: 'fuel',
      },
    });
    expect((await alice.json(`/api/recurring/${rule.body.id}/record`, { method: 'POST' })).body).toEqual({
      recorded: 1,
    });

    const all = (await alice.json<{ items: TransactionDto[] }>('/api/transactions?limit=50')).body.items;
    expect(all.length).toBeGreaterThanOrEqual(4);
    expect(all.some((tx) => tx.excludeFromStats)).toBe(false);
    expect(await stored(id)).toMatchObject({ matchCount: 0 });
  });
});

describe('POST /import/transactions', () => {
  const importCsv = (client: Client, csv: string) => client.json('/api/import/transactions', { body: { csv } });
  const listed = async (client: Client) =>
    (await client.json<{ items: TransactionDto[] }>('/api/transactions?limit=50')).body.items;

  it('applies matching automations to the imported rows without being asked, keeping a mapped category', async () => {
    await createAccount(alice);
    const mapped = await createCategory(alice, 'Groceries');
    const car = await createCategory(alice, 'Car');
    const tag = await createTag(alice, 'Auto');
    const id = await seed({
      userId: alice.userId,
      actions: [
        { type: 'set_category', categoryId: car },
        { type: 'add_tags', tagIds: [tag] },
      ],
    });

    const res = await importCsv(
      alice,
      [
        'date,account,type,amount,category,note',
        '2026-01-05,Wallet,expense,10,,Fuel Shell',
        '2026-01-06,Wallet,expense,11,Groceries,fuel and snacks',
        '2026-01-07,Wallet,expense,12,,Rent',
      ].join('\n'),
    );
    expect(res.status).toBe(201);

    const byNote = new Map((await listed(alice)).map((tx) => [tx.note, tx]));
    expect(byNote.get('Fuel Shell')).toMatchObject({ categoryId: car, tagIds: [tag] });
    expect(byNote.get('fuel and snacks')).toMatchObject({ categoryId: mapped, tagIds: [tag] });
    expect(byNote.get('Rent')).toMatchObject({ categoryId: null, tagIds: [] });
    expect(await stored(id)).toMatchObject({ matchCount: 2 });
  });

  it('keeps the balance and the base amounts of the import, and a dry run changes no automation', async () => {
    await createAccount(alice);
    const id = await seed({ userId: alice.userId });
    const csv = ['date,account,type,amount,note', '2026-01-05,Wallet,expense,10,fuel'].join('\n');

    expect((await alice.json('/api/import/transactions', { body: { csv, dryRun: true } })).status).toBe(200);
    expect(await stored(id)).toMatchObject({ matchCount: 0 });

    await importCsv(alice, csv);
    const [row] = await listed(alice);
    expect(row).toMatchObject({ amount: '10', refAmount: '10', excludeFromStats: true });
    const [account] = (await alice.json<AccountDto[]>('/api/accounts')).body;
    expect(account!.currentBalance).toBe('90');
  });

  it('does not create a payee that an automation replaced', async () => {
    await createAccount(alice);
    const known = await createPayee(alice, 'Known');
    await seed({ userId: alice.userId, actions: [{ type: 'set_payee', payeeId: known }] });

    await importCsv(
      alice,
      ['date,account,type,amount,payee,note', '2026-01-05,Wallet,expense,10,Brand New,fuel'].join('\n'),
    );

    const [row] = await listed(alice);
    expect(row!.payeeId).toBe(known);
    const names = (await alice.json<{ name: string }[]>('/api/payees')).body.map((p) => p.name);
    expect(names).toEqual(['Known']);
  });

  it('never applies another user’s automation', async () => {
    await createAccount(alice);
    const id = await seed({ userId: bob.userId });

    await importCsv(alice, ['date,account,type,amount,note', '2026-01-05,Wallet,expense,10,fuel'].join('\n'));

    expect((await listed(alice))[0]!.excludeFromStats).toBe(false);
    expect(await stored(id)).toMatchObject({ matchCount: 0 });
  });
});

describe('the base currency', () => {
  const DAY = 86_400_000;
  const START = Date.UTC(2026, 0, 2);
  const day = (offset: number) => new Date(START + offset * DAY).toISOString().slice(0, 10);

  afterEach(async () => {
    await finishChange(alice.userId);
  });

  it('is the current one, also while a change of it is still running', async () => {
    await storeRates(
      getDb(env.DB),
      'test',
      [0, 1, 2, 3].flatMap((offset) => [
        { baseCode: 'EUR', quoteCode: 'PLN', date: day(offset), rate: '4' },
        { baseCode: 'EUR', quoteCode: 'USD', date: day(offset), rate: '2' },
      ]),
    );
    const account = await createAccount(alice);
    await seed({
      userId: alice.userId,
      conditions: {
        match: 'all',
        items: [{ field: 'amount', operator: 'gte', value: { min: '50' }, currency: { mode: 'base' } }],
      },
    });

    // 30 USD is 30 in a USD base and 60 PLN once the base is PLN: only the second reaches 50.
    const started = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    expect(started.status).toBe(202);
    const res = await post(alice, spend(account.id, { time: `${day(1)}T12:00:00.000Z`, applyAutomations: true }));

    expect(res.body.refAmount).toBe('60');
    expect(res.body.excludeFromStats).toBe(true);
  });
});

const validBody = (extra: Record<string, unknown> = {}) => ({
  name: 'Fuel',
  conditions: noteContains('fuel'),
  actions: [{ type: 'exclude_from_stats' }],
  ...extra,
});
const create = (client: Client, extra: Record<string, unknown> = {}) =>
  client.json<TransactionAutomationDto & Record<string, any>>('/api/transaction-automations', {
    body: validBody(extra),
  });
const made = async (client: Client, extra: Record<string, unknown> = {}) => {
  const res = await create(client, extra);
  expect(res.status).toBe(201);
  return res.body;
};
const patch = (client: Client, id: string, body: Record<string, unknown>) =>
  client.json<TransactionAutomationDto & Record<string, any>>(`/api/transaction-automations/${id}`, {
    method: 'PATCH',
    body,
  });
const remove = (client: Client, id: string) => client.json(`/api/transaction-automations/${id}`, { method: 'DELETE' });
const reorder = (client: Client, ids: string[]) =>
  client.json<TransactionAutomationDto[]>('/api/transaction-automations/reorder', { method: 'PUT', body: { ids } });
const listed = async (client: Client) =>
  (await client.json<TransactionAutomationDto[]>('/api/transaction-automations')).body;
const names = (list: { name: string }[]) => list.map((a) => a.name);

describe('listing and creating', () => {
  it('lists nothing at first, and answers 401 without a session', async () => {
    expect(await listed(alice)).toEqual([]);
    expect((await fetchWorker('https://api.example.com/api/transaction-automations')).status).toBe(401);
  });

  it('creates an enabled automation at the end of the list, with a trimmed name and no history', async () => {
    const first = await create(alice, { name: '  Fuel  ' });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      name: 'Fuel',
      isEnabled: true,
      position: 0,
      conditions: noteContains('fuel'),
      actions: [{ type: 'exclude_from_stats' }],
      matchCount: 0,
      lastMatchedAt: null,
      pausedReason: null,
    });
    expect(first.body.id).toMatch(/^[0-9a-f]{32}$/);

    const second = await made(alice, { name: 'Rent', isEnabled: false });
    expect(second).toMatchObject({ position: 1, isEnabled: false });
    expect(names(await listed(alice))).toEqual(['Fuel', 'Rent']);
    expect(await listed(bob)).toEqual([]);
  });

  it('puts a new one after the last position, also when a delete left a gap', async () => {
    const [a, b, c] = [
      await made(alice, { name: 'a' }),
      await made(alice, { name: 'b' }),
      await made(alice, { name: 'c' }),
    ];
    await remove(alice, b.id);
    expect((await made(alice, { name: 'd' })).position).toBe(c.position + 1);
    expect(names(await listed(alice))).toEqual(['a', 'c', 'd']);
    expect(a.position).toBe(0);
  });

  it('refuses a body that does not pass the shared schema, naming the problem', async () => {
    const res = await create(alice, { actions: [] });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ error: 'validation_error', issues: [{ path: ['actions'] }] });
    expect((await create(alice, { name: '   ' })).status).toBe(422);
    expect((await create(alice, { conditions: { match: 'all', items: [] } })).status).toBe(422);
  });

  it('allows 100 automations and refuses the 101st', async () => {
    await env.DB.batch(
      Array.from({ length: 99 }, (_, i) =>
        env.DB.prepare(
          `INSERT INTO transaction_automations (user_id, name, position, conditions, actions) VALUES (?, ?, ?, '{}', '[]')`,
        ).bind(alice.userId, `n${i}`, i),
      ),
    );
    expect((await create(alice, { name: 'last' })).body.position).toBe(99);

    const over = await create(alice, { name: 'one too many' });
    expect(over).toMatchObject({ status: 422, body: { error: 'automation_limit' } });
    expect(await listed(alice)).toHaveLength(100);
    // Another user's list is a list of its own.
    expect((await create(bob)).status).toBe(201);
  });

  it('refuses an id that is not the user’s own, naming where it is', async () => {
    const mine = await createCategory(alice);
    const foreign = await createCategory(bob, 'Bobs');
    const ownPayee = await createPayee(alice);
    const result = (extra: Record<string, unknown>) => create(alice, extra);

    const action = await result({
      actions: [{ type: 'exclude_from_stats' }, { type: 'set_category', categoryId: foreign }],
    });
    expect(action).toMatchObject({ status: 422, body: { error: 'stale_reference', path: 'actions[1]' } });
    const unknown = await result({ actions: [{ type: 'set_category', categoryId: 'nope' }] });
    expect(unknown.body).toMatchObject({ error: 'stale_reference', path: 'actions[0]' });
    const tag = await result({ actions: [{ type: 'add_tags', tagIds: [await createTag(alice), 'nope'] }] });
    expect(tag.body).toMatchObject({ path: 'actions[0]' });
    const payee = await result({
      conditions: {
        match: 'any',
        items: [
          { field: 'payee', operator: 'in', value: [ownPayee] },
          { field: 'account', operator: 'in', value: [(await createAccount(bob)).id] },
        ],
      },
    });
    expect(payee.body).toMatchObject({ error: 'stale_reference', path: 'conditions.items[1]' });
    expect((await result({ actions: [{ type: 'set_category', categoryId: mine }] })).status).toBe(201);
    expect(await listed(alice)).toHaveLength(1);
  });
});

describe('updating and deleting', () => {
  it('changes only what is sent, and answers 404 for an unknown id or another user’s', async () => {
    const category = await createCategory(alice);
    const a = await made(alice);

    const renamed = await patch(alice, a.id, { name: '  Petrol ' });
    expect(renamed.body).toMatchObject({
      name: 'Petrol',
      isEnabled: true,
      actions: a.actions,
      conditions: a.conditions,
    });
    const off = await patch(alice, a.id, { isEnabled: false });
    expect(off.body).toMatchObject({ name: 'Petrol', isEnabled: false });
    const edited = await patch(alice, a.id, {
      conditions: { match: 'any', items: [{ field: 'transactionType', operator: 'equals', value: 'income' }] },
      actions: [{ type: 'set_category', categoryId: category }],
    });
    expect(edited.body).toMatchObject({
      conditions: { match: 'any' },
      actions: [{ type: 'set_category', categoryId: category }],
      position: 0,
    });
    expect((await listed(alice))[0]).toEqual(edited.body);

    expect((await patch(alice, a.id, {})).status).toBe(422);
    expect((await patch(alice, a.id, { actions: [] })).status).toBe(422);
    expect((await patch(alice, 'nope', { name: 'x' })).status).toBe(404);
    expect((await patch(bob, a.id, { name: 'stolen' })).status).toBe(404);
    expect((await listed(alice))[0]!.name).toBe('Petrol');
  });

  it('refuses an update that names an id that is not the user’s', async () => {
    const a = await made(alice);
    const foreign = await createCategory(bob, 'Bobs');
    const res = await patch(alice, a.id, { actions: [{ type: 'set_category', categoryId: foreign }] });
    expect(res).toMatchObject({ status: 422, body: { error: 'stale_reference', path: 'actions[0]' } });
    expect((await listed(alice))[0]!.actions).toEqual(a.actions);
  });

  it('deletes one automation and only that, and answers 404 the second time or for another user', async () => {
    const a = await made(alice, { name: 'a' });
    await made(alice, { name: 'b' });

    expect((await remove(bob, a.id)).status).toBe(404);
    expect((await remove(alice, a.id)).status).toBe(204);
    expect((await remove(alice, a.id)).status).toBe(404);
    expect(names(await listed(alice))).toEqual(['b']);
  });
});

describe('reordering', () => {
  it('sets the positions from the list and returns the new order', async () => {
    const [a, b, c] = [
      await made(alice, { name: 'a' }),
      await made(alice, { name: 'b' }),
      await made(alice, { name: 'c' }),
    ];
    await remove(alice, b.id);

    const res = await reorder(alice, [c.id, a.id]);

    expect(res.status).toBe(200);
    expect(names(res.body)).toEqual(['c', 'a']);
    expect(res.body.map((x) => x.position)).toEqual([0, 1]);
    expect(await listed(alice)).toEqual(res.body);
  });

  it('answers 409 unless the list is exactly the user’s automations', async () => {
    const a = await made(alice, { name: 'a' });
    const b = await made(alice, { name: 'b' });
    const bobs = await made(bob, { name: 'x' });

    for (const ids of [[a.id], [a.id, b.id, bobs.id], [a.id, bobs.id], [a.id, 'nope'], []]) {
      expect(await reorder(alice, ids), JSON.stringify(ids)).toMatchObject({
        status: 409,
        body: { error: 'reorder_stale' },
      });
    }
    expect((await reorder(alice, [a.id, a.id])).status).toBe(422);
    expect(names(await listed(alice))).toEqual(['a', 'b']);
    expect((await reorder(alice, [b.id, a.id])).status).toBe(200);
    expect((await reorder(bob, [])).status).toBe(409);
    expect(names(await listed(bob))).toEqual(['x']);
  });

  it('accepts an empty list for a user with no automations', async () => {
    expect(await reorder(bob, [])).toMatchObject({ status: 200, body: [] });
  });
});

describe('when something an automation names is deleted', () => {
  const setCategory = (categoryId: string) => ({ actions: [{ type: 'set_category', categoryId }] });
  const reasonOf = async (client: Client, id: string) => (await listed(client)).find((a) => a.id === id)!;

  it('repoints a category delete that has a replacement, and pauses on any other', async () => {
    const [food, drink, rent] = [
      await createCategory(alice, 'Food'),
      await createCategory(alice, 'Drink'),
      await createCategory(alice, 'Rent'),
    ];
    const repointed = await made(alice, { name: 'a', ...setCategory(food) });
    const unrelated = await made(alice, { name: 'b', ...setCategory(rent) });

    expect((await alice.json(`/api/categories/${food}?replaceWith=${drink}`, { method: 'DELETE' })).status).toBe(204);

    expect(await reasonOf(alice, repointed.id)).toMatchObject({
      isEnabled: true,
      pausedReason: null,
      actions: [{ type: 'set_category', categoryId: drink }],
    });
    expect(await reasonOf(alice, unrelated.id)).toMatchObject({ isEnabled: true, pausedReason: null });

    expect((await alice.json(`/api/categories/${drink}?replaceWith=none`, { method: 'DELETE' })).status).toBe(204);
    const paused = await reasonOf(alice, repointed.id);
    expect(paused).toMatchObject({
      isEnabled: false,
      pausedReason: { kind: 'missing_reference', refType: 'category', refId: drink, label: 'Drink' },
    });
    expect(Date.parse(paused.pausedReason!.at)).not.toBeNaN();
    expect((await reasonOf(alice, unrelated.id)).isEnabled).toBe(true);
  });

  it('pauses on a tag, a payee or an account delete, in an action or a condition, and only those', async () => {
    const tag = await createTag(alice);
    const payee = await createPayee(alice);
    const spare = await createAccount(alice, { name: 'Spare' });
    const byTag = await made(alice, {
      name: 'tag',
      actions: [{ type: 'add_tags', tagIds: [await createTag(alice, 'Other'), tag] }],
    });
    const byPayeeAction = await made(alice, { name: 'payee action', actions: [{ type: 'set_payee', payeeId: payee }] });
    const byPayeeCondition = await made(alice, {
      name: 'payee condition',
      conditions: { match: 'all', items: [{ field: 'payee', operator: 'not_in', value: [payee] }] },
    });
    const byAccount = await made(alice, {
      name: 'account',
      conditions: { match: 'all', items: [{ field: 'account', operator: 'in', value: [spare.id] }] },
    });
    const bystander = await made(alice, { name: 'bystander' });

    expect((await alice.json(`/api/tags/${tag}`, { method: 'DELETE' })).status).toBe(204);
    expect(await reasonOf(alice, byTag.id)).toMatchObject({
      isEnabled: false,
      pausedReason: { refType: 'tag', refId: tag, label: 'Car' },
    });
    expect((await alice.json(`/api/payees/${payee}`, { method: 'DELETE' })).status).toBe(204);
    for (const id of [byPayeeAction.id, byPayeeCondition.id]) {
      expect(await reasonOf(alice, id)).toMatchObject({
        isEnabled: false,
        pausedReason: { refType: 'payee', refId: payee, label: 'Shell' },
      });
    }
    expect((await alice.json(`/api/accounts/${spare.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await reasonOf(alice, byAccount.id)).toMatchObject({
      isEnabled: false,
      pausedReason: { refType: 'account', refId: spare.id, label: 'Spare' },
    });
    expect(await reasonOf(alice, bystander.id)).toMatchObject({ isEnabled: true, pausedReason: null });
  });

  it('does not touch another user’s automations', async () => {
    const mine = await createCategory(alice);
    const theirs = await made(bob, { name: 'theirs' });
    await alice.json(`/api/categories/${mine}?replaceWith=none`, { method: 'DELETE' });
    expect(await reasonOf(bob, theirs.id)).toMatchObject({ isEnabled: true, pausedReason: null });
  });

  it('keeps the reason when it is renamed, refuses to enable it, and clears it once it is fixed', async () => {
    const gone = await createCategory(alice, 'Gone');
    const a = await made(alice, setCategory(gone));
    await alice.json(`/api/categories/${gone}?replaceWith=none`, { method: 'DELETE' });

    const renamed = await patch(alice, a.id, { name: 'Renamed' });
    expect(renamed.body).toMatchObject({ isEnabled: false, pausedReason: { refType: 'category', label: 'Gone' } });

    const enable = await patch(alice, a.id, { isEnabled: true });
    expect(enable).toMatchObject({ status: 422, body: { error: 'stale_reference', path: 'actions[0]' } });
    expect(await reasonOf(alice, a.id)).toMatchObject({ isEnabled: false });

    const fixed = await patch(alice, a.id, { ...setCategory(await createCategory(alice, 'Fresh')), isEnabled: true });
    expect(fixed.body).toMatchObject({ isEnabled: true, pausedReason: null });
    expect(await reasonOf(alice, a.id)).toMatchObject({ isEnabled: true, pausedReason: null });
  });

  it('applies to the ledger: a paused automation no longer changes a new transaction', async () => {
    const account = await createAccount(alice);
    const tag = await createTag(alice);
    await made(alice, { actions: [{ type: 'add_tags', tagIds: [tag] }] });
    await alice.json(`/api/tags/${tag}`, { method: 'DELETE' });

    const res = await post(alice, spend(account.id, { note: 'fuel', applyAutomations: true }));
    expect(res.body.tagIds).toEqual([]);
  });
});

describe('the shared schema and the API’s money strings', () => {
  it('accept the same amount bounds', async () => {
    const { automationConditionsSchema } = await import('@mt/shared');
    const { moneyString } = await import('../src/lib/validation');
    const samples = [
      '0',
      '10',
      '10.5',
      '10.50',
      `1.${'1'.repeat(18)}`,
      `1.${'1'.repeat(19)}`,
      '9'.repeat(18),
      '9'.repeat(19),
      '-1',
      '-0.5',
      '1e3',
      '1.',
      '.5',
      ' 1',
      '1,5',
      'abc',
      '',
    ];
    for (const sample of samples) {
      const bound = automationConditionsSchema.safeParse({
        match: 'all',
        items: [{ field: 'amount', operator: 'gte', value: { min: sample }, currency: { mode: 'transaction' } }],
      }).success;
      // A negative bound is refused on top of what `moneyString` accepts; "-0" is zero and passes both.
      const nonNegative = !sample.startsWith('-') || /^-0(\.0+)?$/.test(sample);
      expect(bound, JSON.stringify(sample)).toBe(moneyString.safeParse(sample).success && nonNegative);
    }
  });
});
