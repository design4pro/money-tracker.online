import { describe, expect, it } from 'vitest';

import {
  autoAddMatches,
  trackerBody,
  trackerFigures,
  trackerMemberRows,
  trackerPatchBody,
  trackerProblem,
  trackerTransactionsBody,
} from '../src';

const row = (type: 'income' | 'expense', refAmount: string) => ({ type, refAmount });

describe('trackerFigures', () => {
  it('sums mixed-currency rows by their base amounts as exact decimal strings', () => {
    const figures = trackerFigures({
      rows: [row('expense', '10.10'), row('expense', '5.05'), row('expense', '0.1'), row('expense', '0.2')],
      limit: null,
      rate: null,
    });
    expect(figures.expenses).toBe('15.45');
    expect(
      trackerFigures({ rows: [row('expense', '0.1'), row('expense', '0.2')], limit: null, rate: null }).spent,
    ).toBe('0.3');
  });

  it('lets income lower spent', () => {
    const figures = trackerFigures({ rows: [row('expense', '100'), row('income', '30.50')], limit: '200', rate: '1' });
    expect(figures).toMatchObject({ expenses: '100', income: '30.5', spent: '69.5', usedPercent: 34.8, left: '130.5' });
  });

  it('never goes below 0% when income exceeds expenses, but keeps spent signed', () => {
    const figures = trackerFigures({ rows: [row('expense', '10'), row('income', '25')], limit: '100', rate: '1' });
    expect(figures).toMatchObject({ spent: '-15', usedPercent: 0, left: '100', over: false });
  });

  it('has no share or left without a limit', () => {
    expect(trackerFigures({ rows: [row('expense', '5')], limit: null, rate: null })).toMatchObject({
      usedPercent: null,
      left: null,
      over: false,
      rateMissing: false,
    });
  });

  it('is 114.0% and over with a negative left when 469.05 is spent of 411.45', () => {
    const figures = trackerFigures({ rows: [row('expense', '469.05')], limit: '411.45', rate: '1' });
    expect(figures).toMatchObject({ usedPercent: 114, left: '-57.6', over: true });
  });

  it('is exactly at the limit: 100%, left 0, not over', () => {
    expect(trackerFigures({ rows: [row('expense', '50')], limit: '50', rate: '1' })).toMatchObject({
      usedPercent: 100,
      left: '0',
      over: false,
    });
  });

  it.each([
    ['1', '3', 33.3],
    ['2', '3', 66.7],
    ['0.5', '1000', 0.1],
    ['0.4', '1000', 0],
  ])('rounds %s of %s half up to one decimal: %s', (spent, limit, percent) => {
    expect(trackerFigures({ rows: [row('expense', spent)], limit, rate: '1' }).usedPercent).toBe(percent);
  });

  it('converts a limit in another currency at the rate, rounded to the base decimals', () => {
    const figures = trackerFigures({ rows: [row('expense', '110')], limit: '100', rate: '1.0875' });
    expect(figures).toMatchObject({ usedPercent: 101.1, left: '-1.25', over: true });
  });

  it('flags a missing rate and leaves the share and left null', () => {
    expect(trackerFigures({ rows: [row('expense', '5')], limit: '100', rate: null })).toMatchObject({
      usedPercent: null,
      left: null,
      over: false,
      rateMissing: true,
      spent: '5',
    });
  });
});

describe('trackerMemberRows', () => {
  const split = (categoryId: string | null, amount: string) => ({ categoryId, amount });
  const member = (over: Record<string, unknown> = {}) => ({
    type: 'expense' as const,
    amount: '100',
    refAmount: '100',
    handPicked: false,
    splits: [] as { categoryId: string | null; amount: string }[],
    ...over,
  });
  const rules = new Set(['food']);

  it('counts a matching split transaction by its parts in the rule categories only', () => {
    const rows = trackerMemberRows([member({ splits: [split('food', '30'), split('fun', '70')] })], rules);
    expect(rows).toEqual([row('expense', '30')]);
  });

  it('counts a hand-picked split transaction whole', () => {
    const rows = trackerMemberRows(
      [member({ handPicked: true, splits: [split('food', '30'), split('fun', '70')] })],
      rules,
    );
    expect(rows).toEqual([row('expense', '100')]);
  });

  it('counts a plain auto-added transaction whole', () => {
    expect(trackerMemberRows([member()], rules)).toEqual([row('expense', '100')]);
  });
});

describe('trackerProblem', () => {
  const ok = { autoAdd: false, categoryIds: [], startDate: null, endDate: null };
  it('refuses auto-add without a category', () => {
    expect(trackerProblem({ ...ok, autoAdd: true })).toBe('tracker_needs_category');
    expect(trackerProblem({ ...ok, autoAdd: true, categoryIds: ['a'] })).toBeNull();
  });
  it('refuses a start after the end but allows the same day and open ends', () => {
    expect(trackerProblem({ ...ok, startDate: '2026-02-01', endDate: '2026-01-31' })).toBe('start_after_end');
    expect(trackerProblem({ ...ok, startDate: '2026-02-01', endDate: '2026-02-01' })).toBeNull();
    expect(trackerProblem({ ...ok, startDate: '2026-02-01' })).toBeNull();
  });
});

describe('tracker bodies', () => {
  it('trims the name and applies defaults', () => {
    expect(trackerBody.parse({ name: '  Trip  ' })).toEqual({
      name: 'Trip',
      autoAdd: false,
      categoryIds: [],
      startDate: null,
      endDate: null,
      limit: null,
    });
  });

  it.each([{ name: ' ' }, { name: 'x'.repeat(201) }])('refuses the name in %j', (body) => {
    expect(trackerBody.safeParse(body).success).toBe(false);
  });

  it.each(['0', '-5', '1e3', 'abc', '0.0'])('refuses the limit %s', (amount) => {
    expect(trackerBody.safeParse({ name: 'a', limit: { amount, currencyCode: 'USD' } }).success).toBe(false);
  });

  it('refuses impossible dates and more than 100 categories', () => {
    expect(trackerBody.safeParse({ name: 'a', startDate: '2026-02-30' }).success).toBe(false);
    expect(trackerBody.safeParse({ name: 'a', startDate: '26-02-01' }).success).toBe(false);
    expect(
      trackerBody.safeParse({ name: 'a', categoryIds: Array.from({ length: 101 }, (_, i) => `c${i}`) }).success,
    ).toBe(false);
  });

  it('patch refuses an empty body and keeps absent fields absent', () => {
    expect(trackerPatchBody.safeParse({}).success).toBe(false);
    expect(trackerPatchBody.parse({ archived: true })).toEqual({ archived: true });
  });

  it('transaction ids are 1 to 100', () => {
    expect(trackerTransactionsBody.safeParse({ transactionIds: [] }).success).toBe(false);
    expect(trackerTransactionsBody.safeParse({ transactionIds: Array(101).fill('a') }).success).toBe(false);
    expect(trackerTransactionsBody.safeParse({ transactionIds: ['a'] }).success).toBe(true);
  });
});

describe('autoAddMatches', () => {
  const followed = new Set(['food', 'groceries']);

  it('matches a transaction without splits through its own category', () => {
    expect(autoAddMatches('groceries', [], followed)).toBe(true);
    expect(autoAddMatches('fun', [], followed)).toBe(false);
    expect(autoAddMatches(null, [], followed)).toBe(false);
  });

  it('matches a split transaction only through its parts, not its own category', () => {
    expect(autoAddMatches('food', ['fun', 'transport'], followed)).toBe(false);
    expect(autoAddMatches('fun', ['fun', 'groceries'], followed)).toBe(true);
    expect(autoAddMatches('food', [null], followed)).toBe(false);
  });
});
