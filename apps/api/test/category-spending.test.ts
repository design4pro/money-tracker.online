import { describe, expect, it } from 'vitest';

import { monthlyNet, netByCategory, rollUp, topRoots } from '../src/lib/category-spending';
import type { CountedRow } from '../src/lib/stats';

const row = (
  type: 'income' | 'expense',
  categoryId: string | null,
  refAmount: string,
  day = '2026-03-10',
): CountedRow => ({
  transactionId: 't',
  time: new Date(`${day}T12:00:00.000Z`),
  categoryId,
  type,
  refAmount,
  payeeId: null,
  tagIds: [],
});
const spend = (categoryId: string | null, refAmount: string, day?: string) =>
  row('expense', categoryId, refAmount, day);
const refund = (categoryId: string | null, refAmount: string, day?: string) =>
  row('income', categoryId, refAmount, day);

const node = (id: string, parentId: string | null = null, name = id) => ({
  id,
  parentId,
  name,
  type: 'custom' as const,
});
// food > cafe > latte; food > market; fun
const tree = [node('food'), node('cafe', 'food'), node('latte', 'cafe'), node('market', 'food'), node('fun')];

const plain = (map: Map<string | null, { toFixed(): string }>) =>
  Object.fromEntries([...map].map(([k, v]) => [k, v.toFixed()]));

describe('netByCategory', () => {
  it('sums decimal strings without float drift', () => {
    expect(plain(netByCategory([spend('food', '0.1'), spend('food', '0.2')]))).toEqual({ food: '0.3' });
  });

  it('nets categorised income against the category and skips income without a category', () => {
    const net = netByCategory([spend('food', '60.5'), refund('food', '10'), refund(null, '1000'), spend(null, '15')]);
    expect(plain(net)).toEqual({ food: '50.5', null: '15' });
  });

  it('counts a category whose refunds exceed its spending as 0', () => {
    expect(plain(netByCategory([spend('food', '5'), refund('food', '20')]))).toEqual({ food: '0' });
  });
});

describe('monthlyNet', () => {
  it('clamps each month on its own and gives every requested month an entry', () => {
    const months = ['2026-02', '2026-03', '2026-04'];
    const result = monthlyNet(
      [spend('food', '10', '2026-02-05'), refund('food', '30', '2026-03-05'), spend('food', '7', '2026-03-06')],
      months,
    );
    expect([...result.keys()]).toEqual(months);
    expect(plain(result.get('2026-02')!)).toEqual({ food: '10' });
    expect(plain(result.get('2026-03')!)).toEqual({ food: '0' });
    expect(plain(result.get('2026-04')!)).toEqual({});
  });

  it('ignores rows outside the months', () => {
    const result = monthlyNet([spend('food', '10', '2026-01-31')], ['2026-02']);
    expect(plain(result.get('2026-02')!)).toEqual({});
  });
});

describe('rollUp', () => {
  const net = (entries: [string | null, string][]) => netByCategory(entries.map(([id, amount]) => spend(id, amount)));
  const out = (map: Map<string, { toFixed(): string }>) =>
    Object.fromEntries([...map].map(([k, v]) => [k, v.toFixed()]));

  it('adds every descendant into its root, three levels deep, and drops uncategorised spending', () => {
    const rolled = rollUp(
      net([
        ['food', '1'],
        ['cafe', '2'],
        ['latte', '4'],
        ['market', '8'],
        ['fun', '16'],
        [null, '32'],
      ]),
      tree,
    );
    expect(out(rolled)).toEqual({ food: '15', fun: '16' });
  });

  it('does not let an over-refunded child reduce its parent', () => {
    const entries = netByCategory([spend('food', '10'), spend('cafe', '5'), refund('cafe', '50')]);
    expect(out(rollUp(entries, tree))).toEqual({ food: '10' });
  });

  it('gives a chosen child its own spending and the chosen parent the rest', () => {
    const rolled = rollUp(
      net([
        ['food', '1'],
        ['cafe', '2'],
        ['latte', '4'],
        ['market', '8'],
      ]),
      tree,
      ['food', 'cafe'],
    );
    expect(out(rolled)).toEqual({ food: '9', cafe: '6' });
  });

  it('drops rows under no chosen category and keeps a zero entry for a chosen one without spending', () => {
    const rolled = rollUp(
      net([
        ['fun', '5'],
        ['market', '3'],
      ]),
      tree,
      ['cafe', 'food'],
    );
    expect(out(rolled)).toEqual({ cafe: '0', food: '3' });
    expect([...rolled.keys()]).toEqual(['cafe', 'food']);
  });
});

describe('topRoots', () => {
  const month = (entries: [string | null, string][]) => netByCategory(entries.map(([id, amount]) => spend(id, amount)));
  const wide = [...tree, node('a', null, 'Alpha'), node('b', null, 'Beta'), node('c', null, 'Gamma')];

  it('ranks root categories by their rolled-up spending over all months', () => {
    const byMonth = new Map([
      [
        '2026-02',
        month([
          ['latte', '30'],
          ['fun', '50'],
        ]),
      ],
      [
        '2026-03',
        month([
          ['market', '30'],
          ['fun', '5'],
        ]),
      ],
    ]);
    expect(topRoots(byMonth, tree, 5)).toEqual(['food', 'fun']);
    expect(topRoots(byMonth, tree, 1)).toEqual(['food']);
  });

  it('breaks ties by name, leaves out uncategorised and empty roots, and honours the limit', () => {
    const byMonth = new Map([
      [
        '2026-03',
        month([
          ['c', '10'],
          ['a', '10'],
          ['b', '10'],
          [null, '99'],
          ['fun', '0'],
        ]),
      ],
    ]);
    expect(topRoots(byMonth, wide, 5)).toEqual(['a', 'b', 'c']);
    expect(topRoots(byMonth, wide, 2)).toEqual(['a', 'b']);
  });

  it('is empty without spending', () => {
    expect(topRoots(new Map([['2026-03', month([])]]), tree, 5)).toEqual([]);
  });
});
