import Big from 'big.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BudgetDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});
afterEach(() => vi.useRealTimers());

const account = async (client: Client, currencyCode: string) =>
  (await client.json('/api/accounts', { body: { name: currencyCode, currencyCode, initialBalance: '0' } })).body
    .id as string;
const category = async (client: Client, name: string) =>
  (await client.json('/api/categories', { body: { name, color: '#ff0000' } })).body.id as string;
const line = async (client: Client, name: string, categoryIds: string[], extra: Record<string, unknown> = {}) =>
  (await client.json('/api/budget/lines', { body: { name, categoryIds, ...extra } })).body.id as string;
const group = async (client: Client, name: string) =>
  (await client.json('/api/budget/groups', { body: { name } })).body.id as string;
const assign = (client: Client, id: string, month: string, amount: string) =>
  client.json(`/api/budget/lines/${id}/assignments/${month}`, { method: 'PUT', body: { amount } });
const spend = (
  client: Client,
  accountId: string,
  categoryId: string,
  refAmount: string,
  time: string,
  type: 'expense' | 'income' = 'expense',
) =>
  client.json('/api/transactions', {
    body: { accountId, categoryId, type, amount: refAmount, refAmount, time: `${time}T12:00:00.000Z` },
  });
const budget = async (client: Client, month: string) =>
  (await client.json<BudgetDto>(`/api/budget?month=${month}`)).body;

type Figures = { assigned: string; carriedIn: string; spent: string; remaining: string };
const identity = (f: Figures) => new Big(f.carriedIn).plus(f.assigned).minus(f.spent).toFixed();
const sum = (items: Figures[], key: keyof Figures) =>
  items.reduce((total, f) => total.plus(f[key]), new Big(0)).toFixed();

describe('budget overview: the breakdown', () => {
  it('adds up to the cent per line, per group and for the month, with mixed currencies and a refund', async () => {
    const [usd, eur, pln] = [await account(alice, 'USD'), await account(alice, 'EUR'), await account(alice, 'PLN')];
    const [rentCat, foodCat, funCat] = [
      await category(alice, 'Rent'),
      await category(alice, 'Food'),
      await category(alice, 'Fun'),
    ];
    const bills = await group(alice, 'Bills');
    const everyday = await group(alice, 'Everyday');
    const rent = await line(alice, 'Rent', [rentCat], { groupId: bills });
    const food = await line(alice, 'Food', [foodCat], { groupId: everyday });
    const fun = await line(alice, 'Fun', [funCat]);
    await assign(alice, rent, '2026-01', '10.10');
    await assign(alice, food, '2026-01', '5.05');
    await assign(alice, fun, '2026-01', '0.3');
    await spend(alice, usd, rentCat, '10.10', '2026-01-03');
    await spend(alice, eur, foodCat, '4.4', '2026-01-04');
    await spend(alice, pln, foodCat, '1.15', '2026-01-05');
    await spend(alice, usd, foodCat, '0.5', '2026-01-06', 'income');
    await spend(alice, usd, funCat, '0.1', '2026-01-07');
    await spend(alice, usd, funCat, '0.2', '2026-01-08');

    const body = await budget(alice, '2026-01');
    const byName = Object.fromEntries(body.lines.map((l) => [l.name, l]));
    expect(byName.Rent).toMatchObject({ assigned: '10.1', spent: '10.1', remaining: '0' });
    expect(byName.Food).toMatchObject({ assigned: '5.05', spent: '5.05', remaining: '0' });
    expect(byName.Fun).toMatchObject({ assigned: '0.3', spent: '0.3', remaining: '0' });
    for (const l of body.lines) expect(l.remaining).toBe(identity(l));
    expect(body.totals).toEqual({ assigned: '15.45', carriedIn: '0', spent: '15.45', remaining: '0' });

    expect(body.groups.map((g) => g.name)).toEqual(['Bills', 'Everyday']);
    for (const g of body.groups) {
      const members = body.lines.filter((l) => l.groupId === g.id);
      for (const key of ['assigned', 'carriedIn', 'spent', 'remaining'] as const) {
        expect(g.totals[key]).toBe(sum(members, key));
      }
      expect(g.totals.remaining).toBe(identity(g.totals));
    }
    const ungrouped = body.lines.filter((l) => l.groupId === null);
    expect(ungrouped.map((l) => l.name)).toEqual(['Fun']);
    for (const key of ['assigned', 'carriedIn', 'spent', 'remaining'] as const) {
      expect(
        new Big(
          sum(
            body.groups.map((g) => g.totals),
            key,
          ),
        )
          .plus(sum(ungrouped, key))
          .toFixed(),
      ).toBe(body.totals[key]);
    }
  });

  it('keeps the identity with a signed carry deficit', async () => {
    const usd = await account(alice, 'USD');
    const cat = await category(alice, 'Food');
    const food = await line(alice, 'Food', [cat], { carry: 'signed' });
    await assign(alice, food, '2026-01', '100.10');
    await assign(alice, food, '2026-02', '50.05');
    await spend(alice, usd, cat, '130.30', '2026-01-10');
    await spend(alice, usd, cat, '0.1', '2026-02-10');

    const february = await budget(alice, '2026-02');
    expect(february.lines[0]).toMatchObject({
      carriedIn: '-30.2',
      assigned: '50.05',
      spent: '0.1',
      remaining: '19.75',
    });
    expect(february.lines[0]!.remaining).toBe(identity(february.lines[0]!));
    expect(february.totals).toEqual({ assigned: '50.05', carriedIn: '-30.2', spent: '0.1', remaining: '19.75' });
  });

  it('is all zero when empty', async () => {
    const none = await budget(alice, '2026-01');
    expect(none).toMatchObject({
      lines: [],
      groups: [],
      note: null,
      totals: { assigned: '0', carriedIn: '0', spent: '0', remaining: '0' },
      pace: { spentPercent: null, expectedPercent: null, state: null },
    });
    const cat = await category(alice, 'Food');
    await line(alice, 'Food', [cat]);
    const unassigned = await budget(alice, '2026-01');
    expect(unassigned.lines[0]).toMatchObject({ assigned: '0', spent: '0', remaining: '0', groupId: null, note: null });
    expect(unassigned.pace.spentPercent).toBeNull();
  });
});

describe('budget groups', () => {
  it('creates, renames, lists in creation order, and deletes leaving its lines ungrouped', async () => {
    const created = await alice.json('/api/budget/groups', { body: { name: '  Bills ' } });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Bills' });
    const second = await group(alice, 'Everyday');
    const rent = await line(alice, 'Rent', [], { groupId: created.body.id });

    expect((await budget(alice, '2026-01')).groups.map((g) => g.name)).toEqual(['Bills', 'Everyday']);
    const renamed = await alice.json(`/api/budget/groups/${second}`, { method: 'PATCH', body: { name: 'Daily' } });
    expect(renamed.body).toMatchObject({ id: second, name: 'Daily' });

    expect((await alice.json(`/api/budget/groups/${created.body.id}`, { method: 'DELETE' })).status).toBe(204);
    const after = await budget(alice, '2026-01');
    expect(after.groups.map((g) => g.name)).toEqual(['Daily']);
    expect(after.lines).toHaveLength(1);
    expect(after.lines[0]).toMatchObject({ id: rent, groupId: null });
  });

  it('moves a line between groups and out of a group', async () => {
    const a = await group(alice, 'A');
    const rent = await line(alice, 'Rent', []);
    await alice.json(`/api/budget/lines/${rent}`, { method: 'PATCH', body: { groupId: a } });
    expect((await budget(alice, '2026-01')).lines[0]!.groupId).toBe(a);
    await alice.json(`/api/budget/lines/${rent}`, { method: 'PATCH', body: { groupId: null } });
    expect((await budget(alice, '2026-01')).lines[0]!.groupId).toBeNull();
  });

  it('rejects a blank or long name', async () => {
    expect((await alice.json('/api/budget/groups', { body: { name: '  ' } })).status).toBe(422);
    expect((await alice.json('/api/budget/groups', { body: { name: 'x'.repeat(201) } })).status).toBe(422);
  });

  it("hides another user's group on every route and as a line's groupId", async () => {
    const mine = await group(alice, 'Mine');
    expect((await bob.json(`/api/budget/groups/${mine}`, { method: 'PATCH', body: { name: 'x' } })).status).toBe(404);
    expect((await bob.json(`/api/budget/groups/${mine}`, { method: 'DELETE' })).status).toBe(404);
    expect((await bob.json('/api/budget/lines', { body: { name: 'L', groupId: mine } })).status).toBe(404);
    const own = await line(bob, 'L', []);
    expect((await bob.json(`/api/budget/lines/${own}`, { method: 'PATCH', body: { groupId: mine } })).status).toBe(404);
    expect((await bob.json('/api/budget/lines', { body: { name: 'L', groupId: 'missing' } })).status).toBe(404);
    expect((await budget(bob, '2026-01')).groups).toEqual([]);
    expect((await budget(alice, '2026-01')).groups).toHaveLength(1);
    // The refused create left no line behind.
    expect((await budget(bob, '2026-01')).lines).toHaveLength(1);
  });
});

describe('budget notes', () => {
  it('sets, reads back, replaces and deletes a month note', async () => {
    const set = await alice.json('/api/budget/notes/2026-01', { method: 'PUT', body: { note: '  Holiday month ' } });
    expect(set).toMatchObject({ status: 200, body: { month: '2026-01', note: 'Holiday month' } });
    expect((await budget(alice, '2026-01')).note).toBe('Holiday month');
    expect((await budget(alice, '2026-02')).note).toBeNull();
    expect((await budget(bob, '2026-01')).note).toBeNull();

    await alice.json('/api/budget/notes/2026-01', { method: 'PUT', body: { note: 'Changed' } });
    expect((await budget(alice, '2026-01')).note).toBe('Changed');
    expect((await alice.json('/api/budget/notes/2026-01', { method: 'PUT', body: { note: '   ' } })).body).toEqual({
      month: '2026-01',
      note: null,
    });
    expect((await budget(alice, '2026-01')).note).toBeNull();
    await alice.json('/api/budget/notes/2026-01', { method: 'PUT', body: { note: 'again' } });
    await alice.json('/api/budget/notes/2026-01', { method: 'PUT', body: { note: null } });
    expect((await budget(alice, '2026-01')).note).toBeNull();
  });

  it('accepts 1000 characters and refuses 1001; rejects a bad month', async () => {
    const put = (note: string, month = '2026-01') =>
      alice.json(`/api/budget/notes/${month}`, { method: 'PUT', body: { note } });
    expect((await put('x'.repeat(1000))).status).toBe(200);
    expect((await put('x'.repeat(1001))).status).toBe(422);
    expect((await put('x', '2026-13')).status).toBe(422);
  });

  it('keeps a line note per line and month, and hides it from other users', async () => {
    const rent = await line(alice, 'Rent', []);
    const url = (month: string) => `/api/budget/lines/${rent}/notes/${month}`;
    expect((await alice.json(url('2026-01'), { method: 'PUT', body: { note: 'Due on the 5th' } })).body).toEqual({
      month: '2026-01',
      note: 'Due on the 5th',
    });
    expect((await budget(alice, '2026-01')).lines[0]!.note).toBe('Due on the 5th');
    expect((await budget(alice, '2026-02')).lines[0]!.note).toBeNull();
    expect((await alice.json(url('2026-01'), { method: 'PUT', body: { note: 'x'.repeat(1001) } })).status).toBe(422);

    expect((await bob.json(url('2026-01'), { method: 'PUT', body: { note: 'mine' } })).status).toBe(404);
    expect((await alice.json(url('2026-01'), { method: 'PUT', body: { note: '' } })).body.note).toBeNull();
    expect((await budget(alice, '2026-01')).lines[0]!.note).toBeNull();
  });

  it('copying a month copies no notes', async () => {
    const rent = await line(alice, 'Rent', []);
    await assign(alice, rent, '2026-01', '10');
    await alice.json('/api/budget/notes/2026-01', { method: 'PUT', body: { note: 'month' } });
    await alice.json(`/api/budget/lines/${rent}/notes/2026-01`, { method: 'PUT', body: { note: 'line' } });
    await alice.json('/api/budget/copy', { body: { from: '2026-01', to: '2026-02' } });
    const february = await budget(alice, '2026-02');
    expect(february.lines[0]).toMatchObject({ assigned: '10', note: null });
    expect(february.note).toBeNull();
  });
});

describe('budget pace', () => {
  const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });

  it('counts the days of the current, a past and a future month', async () => {
    const cat = await category(alice, 'Food');
    const food = await line(alice, 'Food', [cat]);
    await assign(alice, food, '2026-01', '100');
    await assign(alice, food, '2026-02', '100');
    await assign(alice, food, '2026-03', '100');
    at('2026-02-14T10:00:00.000Z');
    expect((await budget(alice, '2026-02')).pace).toMatchObject({
      day: 14,
      days: 28,
      daysLeft: 14,
      expectedPercent: 50,
      basis: 'elapsed',
    });
    expect((await budget(alice, '2026-01')).pace).toMatchObject({
      day: 31,
      days: 31,
      daysLeft: 0,
      expectedPercent: 100,
    });
    expect((await budget(alice, '2026-03')).pace).toMatchObject({ day: 0, days: 31, daysLeft: 31, expectedPercent: 0 });
  });

  it('uses the usual share of the previous 3 months in the current month, and elapsed otherwise', async () => {
    const usd = await account(alice, 'USD');
    const cat = await category(alice, 'Food');
    const food = await line(alice, 'Food', [cat]);
    await assign(alice, food, '2026-01', '100');
    // Day 16 of 31 -> through day 16 (Oct, Dec) and 16 (Nov): shares 25%, 50%, 10%. September is out of the window.
    await spend(alice, usd, cat, '100', '2025-09-01');
    await spend(alice, usd, cat, '25', '2025-10-05');
    await spend(alice, usd, cat, '75', '2025-10-20');
    await spend(alice, usd, cat, '50', '2025-11-10');
    await spend(alice, usd, cat, '50', '2025-11-25');
    await spend(alice, usd, cat, '10', '2025-12-16');
    await spend(alice, usd, cat, '90', '2025-12-17');
    await spend(alice, usd, cat, '20', '2026-01-02');
    at('2026-01-16T10:00:00.000Z');

    expect((await budget(alice, '2026-01')).pace).toEqual({
      day: 16,
      days: 31,
      daysLeft: 15,
      spentPercent: 20,
      expectedPercent: 25,
      basis: 'history',
      state: 'ok',
    });
    // A past month never uses history.
    expect((await budget(alice, '2025-12')).pace.basis).toBe('elapsed');
  });
});
