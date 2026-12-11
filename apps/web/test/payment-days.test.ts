import { describe, expect, it } from 'vitest';
import { DUE_SOON_DAYS, occurrenceState, paymentDays } from '~/lib/payment-days';
import { upcomingOccurrences, type Occurrence } from '~/lib/upcoming';

import type { RecurringPaymentDto } from '@mt/shared';

const rule = (over: Partial<RecurringPaymentDto> = {}): RecurringPaymentDto => ({
  id: 'r',
  name: 'Rent',
  accountId: 'a',
  categoryId: null,
  type: 'expense',
  amount: '10',
  refAmount: '10',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: '2026-01-01',
  endDate: null,
  nextDate: '2026-01-11',
  autoRecord: false,
  status: 'active',
  paymentCount: 0,
  variableAmount: false,
  currencyCode: 'USD',
  occurrenceTotal: null,
  kind: 'subscription',
  ...over,
});

const FROM = '2026-01-01';
const THROUGH = '2026-01-31';
const days = (rules: RecurringPaymentDto[], today: string | null = FROM, before: string | null = today) =>
  paymentDays(upcomingOccurrences(rules, before, THROUGH), FROM, THROUGH, today);

describe('paymentDays', () => {
  it('has a slot for every day of the window, and a monthly payment due in 10 days lands on day 10', () => {
    const list = days([rule()]);
    expect(list).toHaveLength(31);
    expect(list[0]!.date).toBe(FROM);
    expect(list[30]!.date).toBe(THROUGH);
    expect(list.filter((day) => day.out !== '0').map((day) => [list.indexOf(day), day.out])).toEqual([[10, '10']]);
  });

  it('repeats a weekly payment on 5 days', () => {
    const list = days([rule({ unit: 'week', startDate: '2026-01-02', nextDate: '2026-01-02' })]);
    expect(list.filter((day) => day.out !== '0').map((day) => day.date)).toEqual([
      '2026-01-02',
      '2026-01-09',
      '2026-01-16',
      '2026-01-23',
      '2026-01-30',
    ]);
  });

  it('counts an overdue payment on the first day, and its later occurrences on their own days', () => {
    const list = days([rule({ unit: 'week', startDate: '2025-12-29', nextDate: '2025-12-29', refAmount: '7' })]);
    expect(list[0]).toMatchObject({ out: '7', state: 'overdue' });
    expect(list[4]).toMatchObject({ date: '2026-01-05', out: '7' });
    expect(list[4]!.state).toBeNull();
  });

  it('marks days up to 3 days from today as due soon, and none before hydration', () => {
    const rules = [0, 3, 4].map((offset, i) => rule({ id: `r${i}`, nextDate: `2026-01-0${2 + offset}`, unit: 'year' }));
    const today = '2026-01-02';
    const shown = paymentDays(upcomingOccurrences(rules, today, THROUGH), FROM, THROUGH, today);
    expect(shown.filter((day) => day.state === 'due-soon').map((day) => day.date)).toEqual([
      '2026-01-02',
      '2026-01-05',
    ]);
    expect(DUE_SOON_DAYS).toBe(3);
    const server = paymentDays(upcomingOccurrences(rules, '2025-12-31', THROUGH), FROM, THROUGH, null);
    expect(server.filter((day) => day.state !== null)).toEqual([]);
  });

  it('lets overdue beat due soon on a shared day, in either input order', () => {
    const overdue = rule({ id: 'late', nextDate: '2025-12-20', unit: 'year' });
    const soon = rule({ id: 'soon', nextDate: FROM, unit: 'year' });
    for (const rules of [
      [overdue, soon],
      [soon, overdue],
    ]) {
      const occurrences = upcomingOccurrences(rules, FROM, THROUGH);
      expect(paymentDays(occurrences, FROM, THROUGH, FROM)[0]!.state).toBe('overdue');
      expect(paymentDays([...occurrences].reverse(), FROM, THROUGH, FROM)[0]!.state).toBe('overdue');
    }
  });

  it('keeps income and expenses apart', () => {
    const list = days([rule({ refAmount: '25' }), rule({ id: 'pay', type: 'income', refAmount: '100' })]);
    expect(list[10]).toMatchObject({ out: '25', in: '100' });
  });

  it('sums with big.js, losing no precision', () => {
    const list = days([
      rule({ id: 'a', refAmount: '0.1' }),
      rule({ id: 'b', refAmount: '0.2' }),
      rule({ id: 'c', refAmount: '987654321098.76', nextDate: '2026-01-20' }),
      rule({ id: 'd', refAmount: '987654321098.76', nextDate: '2026-01-20' }),
    ]);
    expect(list[10]!.out).toBe('0.3');
    expect(list[19]!.out).toBe('1975308642197.52');
  });

  it('counts a payment with no base value as unconverted, in no sum', () => {
    const list = days([rule({ refAmount: null }), rule({ id: 'b', refAmount: '3' })]);
    expect(list[10]).toMatchObject({ out: '3', in: '0', unconverted: 1 });
  });

  it('keeps a month-end rule on the month end: Jan 31, Feb 28, then Mar 31', () => {
    const occurrences = upcomingOccurrences(
      [rule({ startDate: '2026-01-31', nextDate: '2026-01-31' })],
      '2026-01-31',
      '2026-03-31',
    );
    const list = paymentDays(occurrences, '2026-01-31', '2026-03-31', '2026-01-31');
    expect(list.filter((day) => day.out !== '0').map((day) => day.date)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
  });
});

describe('occurrenceState', () => {
  const at = (date: string, overdue = false): Occurrence => ({ rule: rule(), date, overdue });

  it('is overdue, due soon within 3 days of a known today, or nothing', () => {
    expect(occurrenceState(at('2025-12-30', true), '2026-01-01')).toBe('overdue');
    expect(occurrenceState(at('2026-01-04'), '2026-01-01')).toBe('due-soon');
    expect(occurrenceState(at('2026-01-05'), '2026-01-01')).toBeNull();
    expect(occurrenceState(at('2026-01-02'), null)).toBeNull();
  });
});
