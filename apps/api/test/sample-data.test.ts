import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import { readPreferences } from '@mt/shared/preferences';

import { buildSampleBackup, MissingRateError, seededIds, type SampleDataOptions } from '../src/lib/sample-data';

const TODAY = '2026-12-06';

/** Rates to USD as literals, independent of the generator: 1 EUR = 1.10 USD, 1 PLN = 0.25 USD. */
const TO_USD: Record<string, string> = { USD: '1', EUR: '1.1', PLN: '0.25' };
const convert: SampleDataOptions['convert'] = async ({ currencyCode, amount }) =>
  new Big(amount).times(TO_USD[currencyCode]!).round(2).toFixed();

function counter(prefix = 'id') {
  let n = 0;
  return () => `${prefix}${(n += 1).toString().padStart(6, '0')}`;
}

const build = (over: Partial<SampleDataOptions> = {}) =>
  buildSampleBackup({ today: TODAY, seed: 7, newId: counter(), convert, ...over });

type Row = Record<string, any>;
const rows = (backup: Awaited<ReturnType<typeof build>>, key: string): Row[] =>
  backup.tables.find((table) => table.key === key)!.rows;

describe('buildSampleBackup', () => {
  it('returns the same document for the same day, seed and ids, and another one for another seed', async () => {
    expect(await build()).toEqual(await build());
    expect(await build({ seed: 8 })).not.toEqual(await build());
  });

  it('gives every row a fresh id on each call when the id factory is random', async () => {
    const newId = () => crypto.randomUUID().replaceAll('-', '');
    const idsOf = async () => {
      const backup = await build({ newId });
      return backup.tables.flatMap((table) => table.rows.map((row) => row.id).filter(Boolean));
    };
    const first = await idsOf();
    const second = await idsOf();
    expect(new Set(first).size).toBe(first.length);
    expect(first.filter((id) => second.includes(id))).toEqual([]);
  });

  it('gives every transaction its own time, so no list order depends on ids', async () => {
    const backup = await build({ newId: () => crypto.randomUUID().replaceAll('-', '') });
    const times = rows(backup, 'transactions').map((tx) => (tx.time as Date).toISOString());
    expect(new Set(times).size).toBe(times.length);
    for (const time of times) expect(time).toMatch(/T12:[0-5]\d:00\.000Z$/);
  });

  it('states for each account the balance its real transactions add up to', async () => {
    const backup = await build();
    const transactions = rows(backup, 'transactions');
    for (const account of rows(backup, 'accounts')) {
      let native = new Big(account.initialBalance);
      let ref = new Big(account.refInitialBalance);
      for (const tx of transactions.filter((t) => t.accountId === account.id && !t.isPlanned && !t.deletedAt)) {
        const sign = tx.type === 'income' ? 1 : -1;
        native = native.plus(new Big(tx.amount).times(sign));
        ref = ref.plus(new Big(tx.refAmount).times(sign));
      }
      expect(account.currentBalance, account.name).toBe(native.toFixed());
      expect(account.refCurrentBalance, account.name).toBe(ref.toFixed());
    }
  });

  it('prices each transaction in USD with the rate lookup it was given', async () => {
    const backup = await build();
    for (const tx of rows(backup, 'transactions')) {
      expect(tx.refAmount, tx.id).toBe(new Big(tx.amount).times(TO_USD[tx.currencyCode]!).round(2).toFixed());
    }
  });

  it('writes every transfer as an expense leg and an income leg with one base-currency value', async () => {
    const legs = rows(await build(), 'transactions').filter((t) => t.transferId);
    const byTransfer = new Map<string, Row[]>();
    for (const leg of legs) byTransfer.set(leg.transferId, [...(byTransfer.get(leg.transferId) ?? []), leg]);
    expect(byTransfer.size).toBeGreaterThan(36);
    for (const [, pair] of byTransfer) {
      expect(pair.map((leg) => leg.type).sort()).toEqual(['expense', 'income']);
      expect(pair[0]!.refAmount).toBe(pair[1]!.refAmount);
      expect(pair[0]!.accountId).not.toBe(pair[1]!.accountId);
      expect(pair.every((leg) => leg.transferNature === 'transfer_between_user_accounts')).toBe(true);
    }
    const crossCurrency = [...byTransfer.values()].filter((pair) => pair[0]!.currencyCode !== pair[1]!.currencyCode);
    expect(crossCurrency.length).toBeGreaterThan(0);
  });

  it('keeps money as decimal strings everywhere', async () => {
    const moneyKeys = new Set([
      'amount',
      'refAmount',
      'initialBalance',
      'refInitialBalance',
      'currentBalance',
      'refCurrentBalance',
      'creditLimit',
      'refCreditLimit',
      'targetAmount',
      'fixedAmount',
      'sharePercent',
    ]);
    const backup = await build();
    let checked = 0;
    for (const { rows: tableRows } of backup.tables) {
      for (const row of tableRows) {
        for (const [key, value] of Object.entries(row)) {
          if (!moneyKeys.has(key) || value === null) continue;
          checked += 1;
          expect(typeof value, key).toBe('string');
          expect(value as string, key).toMatch(/^-?\d+(\.\d+)?$/);
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('covers 36 months of history with real, planned, excluded and split transactions', async () => {
    const backup = await build();
    const transactions = rows(backup, 'transactions');
    const real = transactions.filter((t) => !t.isPlanned);
    const days = real.map((t) => (t.time as Date).toISOString().slice(0, 10)).sort();
    expect(days[0]! <= '2024-01-31').toBe(true);
    expect(days[0]! >= '2024-01-01').toBe(true);
    expect(days.at(-1)! <= TODAY).toBe(true);
    expect(days.filter((day) => day.startsWith('2026-12')).length).toBeGreaterThan(0);

    const planned = transactions.filter((t) => t.isPlanned);
    expect(planned.length).toBeGreaterThan(0);
    expect(planned.every((t) => (t.time as Date).toISOString().slice(0, 10) > TODAY)).toBe(true);
    expect(transactions.some((t) => t.excludeFromStats)).toBe(true);

    const splits = rows(backup, 'transactionSplits');
    expect(splits.length).toBeGreaterThan(0);
    for (const id of new Set(splits.map((s) => s.transactionId))) {
      const own = splits.filter((s) => s.transactionId === id);
      const total = own.reduce((sum, s) => sum.plus(s.amount), new Big(0));
      expect(total.eq(transactions.find((t) => t.id === id)!.amount)).toBe(true);
    }
  });

  it('has settings, currencies, accounts, nested categories, payees with aliases and tags', async () => {
    const backup = await build();
    expect(backup.settings?.baseCurrencyCode).toBe('USD');
    expect(rows(backup, 'currencies').map((c) => c.currencyCode)).toEqual(['USD', 'EUR', 'PLN']);

    const accounts = rows(backup, 'accounts');
    expect(accounts.map((a) => [a.category, a.currencyCode])).toEqual([
      ['current-account', 'USD'],
      ['saving', 'USD'],
      ['cash', 'PLN'],
      ['credit-card', 'EUR'],
    ]);
    expect(new Big(accounts[3]!.creditLimit).gt(0)).toBe(true);

    const categories = rows(backup, 'categories');
    expect(categories.filter((c) => c.parentId).length).toBeGreaterThan(3);
    expect(categories.map((c) => c.key)).toEqual(expect.arrayContaining(['groceries', 'restaurants', 'income']));
    expect(rows(backup, 'payeeAliases').length).toBeGreaterThan(0);
    expect(rows(backup, 'tags').length).toBeGreaterThan(0);
    expect(rows(backup, 'transactionTags').length).toBeGreaterThan(0);
  });

  it('sets up budget, goals, recurring payments and preferences that point at its own rows', async () => {
    const backup = await build();
    const categoryIds = new Set(rows(backup, 'categories').map((c) => c.id));
    const accountIds = new Set(rows(backup, 'accounts').map((a) => a.id));

    expect(rows(backup, 'budgetLines').length).toBeGreaterThanOrEqual(4);
    expect(rows(backup, 'budgetLineCategories').every((l) => categoryIds.has(l.categoryId))).toBe(true);
    const months = rows(backup, 'budgetAssignments').map((a) => a.month);
    expect(months).toContain('2026-12');
    const groups = rows(backup, 'budgetLineGroups');
    expect(groups.map((g) => g.name)).toEqual(['Everyday', 'Life']);
    const lineGroups = Object.fromEntries(
      rows(backup, 'budgetLines').map((l) => [l.name, groups.find((g) => g.id === l.groupId)?.name]),
    );
    expect(lineGroups).toEqual({
      Groceries: 'Everyday',
      'Eating out': 'Everyday',
      Transport: 'Everyday',
      Fun: 'Life',
      Shopping: 'Life',
    });
    expect(rows(backup, 'budgetMonthNotes')).toEqual([{ month: '2026-12', note: expect.any(String) }]);

    expect(rows(backup, 'goals').length).toBeGreaterThanOrEqual(2);
    const goalAccounts = rows(backup, 'goalAccounts');
    expect(goalAccounts.length).toBeGreaterThan(0);
    expect(
      goalAccounts.every((g) => accountIds.has(g.accountId) && (g.sharePercent === null) !== (g.fixedAmount === null)),
    ).toBe(true);

    const recurring = rows(backup, 'recurringPayments');
    expect(recurring.length).toBeGreaterThanOrEqual(3);
    expect(recurring.every((r) => r.nextDate > TODAY)).toBe(true);
    const recorded = rows(backup, 'transactions').filter((t) => t.recurringId);
    expect(recorded.length).toBeGreaterThan(36);

    const preferences = readPreferences(backup.settings?.preferences as string);
    expect(preferences.watchedCategoryIds!.every((id) => categoryIds.has(id))).toBe(true);
    expect(preferences.fire?.birthYear).toBeGreaterThan(1900);
  });

  it('has a variable bill, an installment under way, a rule in another currency and a candidate', async () => {
    const backup = await build();
    const rules = Object.fromEntries(rows(backup, 'recurringPayments').map((r) => [r.name, r]));
    const transactions = rows(backup, 'transactions');
    const paymentsOf = (name: string) => transactions.filter((t) => t.recurringId === rules[name].id);
    const accountCurrency = new Map(rows(backup, 'accounts').map((a) => [a.id, a.currencyCode]));

    // The bill: never recorded automatically, and its payments differ from the estimate and from each other.
    expect(rules.Electricity).toMatchObject({ kind: 'bill', variableAmount: true, autoRecord: false });
    expect(new Set(paymentsOf('Electricity').map((t) => t.amount)).size).toBeGreaterThan(6);

    // The installment: 12 monthly payments from 24 April 2026, of which 24 April to 24 November have passed.
    expect(rules['New phone']).toMatchObject({
      kind: 'installment',
      startDate: '2026-04-24',
      endDate: '2027-03-24',
      nextDate: '2026-12-24',
    });
    expect(paymentsOf('New phone').map((t) => t.occurrenceDate)).toEqual(
      ['04', '05', '06', '07', '08', '09', '10', '11'].map((month) => `2026-${month}-24`),
    );

    // The rule in euros is paid from a dollar account: 9.99 EUR at 1.10 is 10.99 USD.
    const cloud = rules['Cloud storage'];
    expect(cloud).toMatchObject({ currencyCode: 'EUR', amount: '9.99' });
    expect(accountCurrency.get(cloud.accountId)).toBe('USD');
    expect(paymentsOf('Cloud storage').length).toBeGreaterThan(30);
    for (const payment of paymentsOf('Cloud storage')) {
      expect(payment).toMatchObject({ currencyCode: 'USD', amount: '10.99' });
    }

    const internet = transactions.filter((t) => t.note === 'FiberNet internet');
    expect(internet.length).toBeGreaterThan(30);
    expect(internet.every((t) => t.recurringId === null)).toBe(true);
  });

  it('sets up two auto-add trackers over the last 30 days, one over its limit, and a hand-picked trip', async () => {
    const backup = await build();
    const trackers = rows(backup, 'trackers');
    expect(trackers.map((t) => [t.name, t.autoAdd])).toEqual([
      ['Groceries', true],
      ['Eating out', true],
      ['Weekend in Kraków', false],
    ]);
    const byName = Object.fromEntries(trackers.map((t) => [t.name, t]));
    const categoryByName = new Map(rows(backup, 'categories').map((c) => [c.name, c.id]));
    expect(rows(backup, 'trackerCategories')).toEqual([
      { trackerId: byName.Groceries.id, categoryId: categoryByName.get('Groceries') },
      { trackerId: byName['Eating out'].id, categoryId: categoryByName.get('Restaurants') },
    ]);

    // A hand sum of the base amounts in the window: a split transaction counts its share in the category.
    const spentIn = (categoryName: string) => {
      const category = categoryByName.get(categoryName);
      const splits = rows(backup, 'transactionSplits');
      let total = new Big(0);
      for (const tx of rows(backup, 'transactions')) {
        const day = (tx.time as Date).toISOString().slice(0, 10);
        if (tx.transferId || tx.isPlanned || tx.excludeFromStats || day < '2026-11-07' || day > TODAY) continue;
        const sign = tx.type === 'income' ? -1 : 1;
        const parts = splits.filter((p) => p.transactionId === tx.id);
        if (parts.length === 0 && tx.categoryId === category) total = total.plus(new Big(tx.refAmount).times(sign));
        for (const part of parts.filter((p) => p.categoryId === category)) {
          total = total.plus(new Big(tx.refAmount).times(part.amount).div(tx.amount).times(sign));
        }
      }
      return total;
    };
    for (const [name, category] of [
      ['Groceries', 'Groceries'],
      ['Eating out', 'Restaurants'],
    ] as const) {
      expect(byName[name]).toMatchObject({ startDate: '2026-11-07', endDate: TODAY, limitCurrencyCode: 'USD' });
      const share = spentIn(category).div(byName[name].limitAmount);
      if (name === 'Groceries') expect([share.gte(0.68), share.lte(0.71)]).toEqual([true, true]);
      else expect(share.gt(1)).toBe(true);
    }

    expect(byName['Weekend in Kraków']).toMatchObject({ startDate: null, endDate: null, limitAmount: null });
    const picked = rows(backup, 'trackerTransactions');
    expect(picked.every((l) => l.trackerId === byName['Weekend in Kraków'].id && l.excluded !== true)).toBe(true);
    const trip = rows(backup, 'transactions').filter((t) => picked.some((l) => l.transactionId === t.id));
    expect(trip).toHaveLength(4);
    expect(new Set(trip.map((t) => t.currencyCode))).toEqual(new Set(['PLN', 'EUR']));
    expect(trip.every((t) => !t.isPlanned && !t.transferId)).toBe(true);
  });

  it('has one transaction group, the weekend trip, that ends with the newest real transaction', async () => {
    const backup = await build();
    const groups = rows(backup, 'transactionGroups');
    expect(groups.map((g) => g.name)).toEqual(['Weekend in Kraków']);
    const items = rows(backup, 'transactionGroupItems');
    expect(items.every((item) => item.groupId === groups[0]!.id)).toBe(true);
    expect(items.length).toBeGreaterThanOrEqual(4);
    expect(items.length).toBeLessThanOrEqual(6);
    expect(new Set(items.map((item) => item.transactionId)).size).toBe(items.length);

    const transactions = rows(backup, 'transactions');
    const members = items.map((item) => transactions.find((t) => t.id === item.transactionId)!);
    expect(members.every((t) => t && !t.isPlanned && !t.deletedAt && !t.transferId)).toBe(true);
    const days = members.map((t) => (t.time as Date).toISOString().slice(0, 10)).sort();
    expect([days[0], days.at(-1)]).toEqual(['2026-12-04', TODAY]);

    // The Latest transactions widget shows the newest rows, so the group is on it.
    const newest = Math.max(...transactions.filter((t) => !t.isPlanned).map((t) => (t.time as Date).getTime()));
    expect(Math.max(...members.map((t) => (t.time as Date).getTime()))).toBe(newest);
  });

  it('refuses to build when a currency has no rate', async () => {
    await expect(build({ convert: async ({ currencyCode }) => (currencyCode === 'PLN' ? null : '1') })).rejects.toThrow(
      MissingRateError,
    );
  });
});

describe('seededIds', () => {
  const take = (next: () => string, n: number) => Array.from({ length: n }, next);

  it('repeats the same ids for the same seed and salt, and other ids for another seed or salt', () => {
    expect(take(seededIds(1, 'a'), 50)).toEqual(take(seededIds(1, 'a'), 50));
    expect(take(seededIds(1, 'a'), 5)).not.toEqual(take(seededIds(2, 'a'), 5));
    expect(take(seededIds(1, 'a'), 5)).not.toEqual(take(seededIds(1, 'b'), 5));
  });

  it('gives 32 hex characters, like a UUID without dashes, and never the same id twice', () => {
    const ids = take(seededIds(1, 'a'), 20_000);
    for (const id of ids.slice(0, 100)) expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('makes a whole sample document that is identical on every build', async () => {
    const withIds = (salt: string) => build({ newId: seededIds(7, salt) });
    expect(await withIds('x')).toEqual(await withIds('x'));
    expect(await withIds('x')).not.toEqual(await withIds('y'));
  });
});
