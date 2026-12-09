import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountDto, TransactionDto } from '@mt/shared';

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
    expect((await alice.json(`/api/recurring/${rule.body.id}/record`, { method: 'POST' })).body).toEqual({ recorded: 1 });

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
