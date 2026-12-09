import { describe, expect, it } from 'vitest';

import { budgetPace, historyShare, type MonthSpend } from '../src';

const line = (id: string, assigned: string, carriedIn = '0') => ({ id, assigned, carriedIn });
const totalsOf = (assigned: string, spent: string, carriedIn = '0') => ({
  assigned,
  carriedIn,
  spent,
  remaining: String(Number(assigned) + Number(carriedIn) - Number(spent)),
});
const june = (day: number) => new Date(Date.UTC(2026, 5, day, 12));

describe('budgetPace', () => {
  it('spent 30% of 1000 on day 23 of 30 is 76.7% elapsed and ok', () => {
    const pace = budgetPace({
      lines: [line('a', '1000')],
      totals: totalsOf('1000', '300'),
      month: '2026-06',
      today: june(23),
      history: {},
    });
    expect(pace).toEqual({
      day: 23,
      days: 30,
      daysLeft: 7,
      spentPercent: 30,
      expectedPercent: 76.7,
      basis: 'elapsed',
      state: 'ok',
    });
  });

  it('counts income (negative spent) as 0 and a negative carry as funding nothing', () => {
    const income = budgetPace({
      lines: [line('a', '100')],
      totals: totalsOf('100', '-50'),
      month: '2026-06',
      today: june(10),
      history: {},
    });
    expect(income.spentPercent).toBe(0);
    const debt = budgetPace({
      lines: [line('a', '100', '-40')],
      totals: totalsOf('100', '50', '-40'),
      month: '2026-06',
      today: june(10),
      history: {},
    });
    expect(debt.spentPercent).toBe(50);
  });

  it('nothing funded: null without spending, 100% when something was spent', () => {
    const none = budgetPace({ lines: [], totals: totalsOf('0', '0'), month: '2026-06', today: june(5), history: {} });
    expect(none.spentPercent).toBeNull();
    expect(none.expectedPercent).toBeNull();
    expect(none.state).toBeNull();
    const spent = budgetPace({
      lines: [line('a', '0')],
      totals: totalsOf('0', '20'),
      month: '2026-06',
      today: june(5),
      history: {},
    });
    expect(spent.spentPercent).toBe(100);
    expect(spent.state).toBe('over');
  });

  it('a future month has not started, a past month is over', () => {
    const args = { lines: [line('a', '100')], totals: totalsOf('100', '0'), history: {} };
    const future = budgetPace({ ...args, month: '2026-08', today: june(15) });
    expect(future).toMatchObject({ day: 0, days: 31, daysLeft: 31, expectedPercent: 0 });
    const past = budgetPace({ ...args, month: '2026-05', today: june(15) });
    expect(past).toMatchObject({ day: 31, days: 31, daysLeft: 0, expectedPercent: 100 });
  });

  it('ahead above 15 points, not at 15', () => {
    const at = (spent: string) =>
      budgetPace({
        lines: [line('a', '1000')],
        totals: totalsOf('1000', spent),
        month: '2026-06',
        today: june(15), // 50%
        history: {},
      }).state;
    expect(at('650')).toBe('ok');
    expect(at('651')).toBe('ahead');
  });

  it('compares the gap to the tolerance exactly when the expected percent is not round', () => {
    const usual = {
      days: 30,
      spend: [
        { day: 1, amount: '504' },
        { day: 29, amount: '496' },
      ],
    };
    const at = (spent: string) =>
      budgetPace({
        lines: [line('a', '1000')],
        totals: totalsOf('1000', spent),
        month: '2026-06',
        today: june(15),
        history: { a: [usual, usual] },
      });
    expect(at('654').expectedPercent).toBe(50.4);
    expect(at('654').state).toBe('ok'); // 65.4 - 50.4 is exactly 15
    expect(at('655').state).toBe('ahead');
  });

  it('over when nothing remains, whatever the share', () => {
    const pace = budgetPace({
      lines: [line('a', '100')],
      totals: totalsOf('100', '120'),
      month: '2026-06',
      today: june(30),
      history: {},
    });
    expect(pace.state).toBe('over');
  });

  it('mixes history and elapsed lines weighted by funding', () => {
    const month = (days: number, spend: [number, string][]): MonthSpend => ({
      days,
      spend: spend.map(([day, amount]) => ({ day, amount })),
    });
    // Day 15 of 30: through day 15 of 30 (April), 16 of 31 (May), 15 of 30 (March) -> history 20%, 20%, 20%.
    const history = {
      a: [
        month(30, [
          [1, '20'],
          [29, '80'],
        ]),
        month(31, [
          [16, '20'],
          [30, '80'],
        ]),
        month(30, [
          [2, '20'],
          [20, '80'],
        ]),
      ],
    };
    const pace = budgetPace({
      lines: [line('a', '100'), line('b', '300')],
      totals: totalsOf('400', '0'),
      month: '2026-06',
      today: june(15),
      history,
    });
    // a: 20% on 100, b: 50% on 300 -> (20 + 150) / 400 = 42.5%
    expect(pace.expectedPercent).toBe(42.5);
    expect(pace.basis).toBe('history');
  });
});

describe('historyShare', () => {
  const month = (days: number, spend: [number, string][]): MonthSpend => ({
    days,
    spend: spend.map(([day, amount]) => ({ day, amount })),
  });

  it('is the median share of the months that had spending', () => {
    const share = historyShare({
      months: [
        month(30, [
          [1, '10'],
          [30, '90'],
        ]),
        month(30, [
          [1, '50'],
          [30, '50'],
        ]),
        month(30, [
          [1, '30'],
          [30, '70'],
        ]),
      ],
      day: 15,
      days: 30,
    });
    expect(share?.toFixed()).toBe('0.3');
  });

  it('needs at least 2 months with net spending above 0', () => {
    expect(historyShare({ months: [month(30, [[1, '10']])], day: 15, days: 30 })).toBeNull();
    expect(historyShare({ months: [month(30, [[1, '10']]), month(30, [[1, '-5']])], day: 15, days: 30 })).toBeNull();
  });

  it('never rounds a whole day up', () => {
    // Day 10 of 30 over a 30-day month: exactly day 10, so spending on day 11 stays out.
    const share = historyShare({
      months: [
        month(30, [
          [10, '1'],
          [11, '1'],
        ]),
        month(30, [
          [10, '1'],
          [11, '1'],
        ]),
      ],
      day: 10,
      days: 30,
    });
    expect(share?.toFixed()).toBe('0.5');
  });

  it('scales the day to a longer month and clamps the share to 0..1', () => {
    // Day 15 of 30 -> ceil(15 * 31 / 30) = 16 of 31.
    const share = historyShare({
      months: [
        month(31, [
          [16, '1'],
          [17, '1'],
        ]),
        month(31, [
          [16, '1'],
          [17, '1'],
        ]),
      ],
      day: 15,
      days: 30,
    });
    expect(share?.toFixed()).toBe('0.5');
    const clamped = historyShare({
      months: [
        month(30, [
          [1, '5'],
          [2, '-3'],
        ]),
        month(30, [
          [1, '5'],
          [2, '-3'],
        ]),
      ],
      day: 1,
      days: 30,
    });
    expect(clamped?.toFixed()).toBe('1');
  });
});
