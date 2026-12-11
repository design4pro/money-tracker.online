import { describe, expect, it } from 'vitest';

import {
  isOccurrence,
  isValidDay,
  nextOccurrenceAfter,
  occurrenceAt,
  occurrenceCount,
  occurrencesBefore,
  type Recurrence,
} from '../src';

const rule = (startDate: string, unit: Recurrence['unit'], interval = 1): Recurrence => ({ startDate, unit, interval });

describe('isValidDay', () => {
  it.each(['2026-01-31', '2024-02-29'])('accepts %s', (day) => expect(isValidDay(day)).toBe(true));
  it.each(['2026-02-29', '2026-13-01', '2026-00-10', '2026-1-1', 'x'])('rejects %s', (day) =>
    expect(isValidDay(day)).toBe(false),
  );
});

describe('occurrenceAt', () => {
  it('steps days and weeks', () => {
    expect(occurrenceAt(rule('2026-01-30', 'day', 3), 2)).toBe('2026-02-05');
    expect(occurrenceAt(rule('2026-01-05', 'week', 2), 3)).toBe('2026-02-16');
  });

  it('keeps the day of month and clamps it in short months, returning to it afterwards', () => {
    const monthly = rule('2026-01-31', 'month');
    expect([1, 2, 3].map((i) => occurrenceAt(monthly, i))).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
    expect(occurrenceAt(monthly, 13)).toBe('2027-02-28');
  });

  it('steps years, including the leap day', () => {
    const yearly = rule('2024-02-29', 'year');
    expect([1, 2, 4].map((i) => occurrenceAt(yearly, i))).toEqual(['2025-02-28', '2026-02-28', '2028-02-29']);
  });

  it('supports every N months across a year boundary', () => {
    expect(occurrenceAt(rule('2026-11-15', 'month', 3), 1)).toBe('2027-02-15');
  });
});

describe('nextOccurrenceAfter', () => {
  it('returns the start date for a day before it', () => {
    expect(nextOccurrenceAfter(rule('2026-03-01', 'month'), '2026-01-01', null)).toBe('2026-03-01');
  });

  it('is strictly after the given day', () => {
    expect(nextOccurrenceAfter(rule('2026-01-31', 'month'), '2026-01-31', null)).toBe('2026-02-28');
    expect(nextOccurrenceAfter(rule('2026-01-01', 'week'), '2026-01-03', null)).toBe('2026-01-08');
    expect(nextOccurrenceAfter(rule('2026-01-01', 'week'), '2026-01-08', null)).toBe('2026-01-15');
    expect(nextOccurrenceAfter(rule('2026-01-01', 'day', 10), '2026-06-01', null)).toBe('2026-06-10');
  });

  it('finds the next occurrence far from the start without walking every step', () => {
    expect(nextOccurrenceAfter(rule('2000-01-01', 'day'), '2026-12-02', null)).toBe('2026-12-03');
    expect(nextOccurrenceAfter(rule('2000-01-15', 'month', 2), '2026-12-02', null)).toBe('2027-01-15');
  });

  it('ends after the end date', () => {
    expect(nextOccurrenceAfter(rule('2026-01-01', 'month'), '2026-03-01', '2026-03-15')).toBeNull();
    expect(nextOccurrenceAfter(rule('2026-01-01', 'month'), '2026-02-01', '2026-03-01')).toBe('2026-03-01');
  });
});

describe('isOccurrence', () => {
  it('accepts the days on the schedule, clamped month ends included', () => {
    const monthly = rule('2026-01-31', 'month');
    for (const day of ['2026-01-31', '2026-02-28', '2026-03-31']) expect(isOccurrence(monthly, day, null)).toBe(true);
    for (const day of ['2026-02-27', '2026-03-28', '2026-03-01']) expect(isOccurrence(monthly, day, null)).toBe(false);
  });

  it('follows the interval of day, week and year steps', () => {
    expect(isOccurrence(rule('2026-01-30', 'day', 3), '2026-02-05', null)).toBe(true);
    expect(isOccurrence(rule('2026-01-30', 'day', 3), '2026-02-04', null)).toBe(false);
    expect(isOccurrence(rule('2026-01-05', 'week', 2), '2026-02-16', null)).toBe(true);
    expect(isOccurrence(rule('2026-01-05', 'week', 2), '2026-02-09', null)).toBe(false);
    expect(isOccurrence(rule('2024-02-29', 'year'), '2025-02-28', null)).toBe(true);
    expect(isOccurrence(rule('2024-02-29', 'year', 2), '2025-02-28', null)).toBe(false);
  });

  it('is false before the start date and after the end date, which is itself allowed', () => {
    const monthly = rule('2026-03-15', 'month');
    expect(isOccurrence(monthly, '2026-02-15', null)).toBe(false);
    expect(isOccurrence(monthly, '2026-05-15', '2026-05-15')).toBe(true);
    expect(isOccurrence(monthly, '2026-06-15', '2026-05-15')).toBe(false);
  });

  it('is false for text that is not a real day', () => {
    for (const day of ['2026-02-30', '2026-2-1', 'x'])
      expect(isOccurrence(rule('2026-01-01', 'day'), day, null)).toBe(false);
  });
});

describe('occurrencesBefore', () => {
  const today = '2026-12-07';
  const days = (
    schedule: Recurrence & { nextDate: string | null; endDate?: string | null },
    options: { before?: string; limit?: number } = {},
  ) => occurrencesBefore({ endDate: null, ...schedule }, { today, limit: 24, ...options });
  const monthly = { ...rule('2026-01-31', 'month'), nextDate: '2026-04-30' };

  it('lists from the next occurrence back to the start date, newest first', () => {
    expect(days(monthly)).toEqual(['2026-04-30', '2026-03-31', '2026-02-28', '2026-01-31']);
  });

  it('stops at the limit and continues strictly before a given day', () => {
    expect(days(monthly, { limit: 2 })).toEqual(['2026-04-30', '2026-03-31']);
    expect(days(monthly, { before: '2026-03-31', limit: 2 })).toEqual(['2026-02-28', '2026-01-31']);
    // A day off the schedule works too: everything earlier than it.
    expect(days(monthly, { before: '2026-03-30' })).toEqual(['2026-02-28', '2026-01-31']);
  });

  it('is empty before the start date and never goes past the next occurrence', () => {
    expect(days(monthly, { before: '2026-01-31' })).toEqual([]);
    expect(days(monthly, { before: '2025-06-01' })).toEqual([]);
    expect(days(monthly, { before: '2027-01-01', limit: 1 })).toEqual(['2026-04-30']);
  });

  it('starts an ended rule at the last occurrence on or before its end date', () => {
    const ended = { ...rule('2026-01-31', 'month'), nextDate: null, endDate: '2026-03-30' };
    expect(days(ended)).toEqual(['2026-02-28', '2026-01-31']);
  });

  it('starts an ended rule whose end date was removed at today', () => {
    expect(days({ ...rule('2026-09-15', 'month'), nextDate: null })).toEqual([
      '2026-11-15',
      '2026-10-15',
      '2026-09-15',
    ]);
    expect(days({ ...rule('2027-01-01', 'month'), nextDate: null })).toEqual([]);
  });

  it('jumps straight to the newest days of long day and week rules', () => {
    expect(days({ ...rule('1900-01-01', 'day'), nextDate: '2026-03-02' }, { limit: 3 })).toEqual([
      '2026-03-02',
      '2026-03-01',
      '2026-02-28',
    ]);
    expect(
      days({ ...rule('2026-01-05', 'week', 2), nextDate: '2026-03-02' }, { before: '2026-02-20', limit: 2 }),
    ).toEqual(['2026-02-16', '2026-02-02']);
  });
});

describe('occurrenceCount', () => {
  it.each([
    ['monthly from the 31st, ending on a clamped day', rule('2026-01-31', 'month'), '2026-04-30', 4],
    ['monthly from the 31st, ending the day before a clamped day', rule('2026-01-31', 'month'), '2026-02-27', 1],
    ['yearly from 29 February, ending in a common year', rule('2024-02-29', 'year'), '2027-02-28', 4],
    ['yearly from 29 February, ending before the next leap day', rule('2024-02-29', 'year'), '2028-02-28', 4],
    ['weekly', rule('2026-01-05', 'week'), '2026-02-02', 5],
    ['every third month', rule('2026-01-15', 'month', 3), '2026-10-15', 4],
    ['ending on the start date', rule('2026-01-31', 'month'), '2026-01-31', 1],
    ['ending between two occurrences', rule('2026-01-05', 'week', 2), '2026-02-01', 2],
    ['ending before the start date', rule('2026-01-31', 'month'), '2026-01-30', 0],
  ])('%s', (_, recurrence, endDate, total) => {
    expect(occurrenceCount(recurrence, endDate)).toBe(total);
  });

  it('is null without an end date', () => {
    expect(occurrenceCount(rule('2026-01-31', 'month'), null)).toBeNull();
  });

  it.each([rule('2026-01-31', 'month'), rule('2026-01-05', 'week')])(
    'turns the day of the Nth occurrence back into N ($unit from $startDate)',
    (recurrence) => {
      const counts = Array.from({ length: 36 }, (_, i) => i + 1);
      expect(counts.map((n) => occurrenceCount(recurrence, occurrenceAt(recurrence, n - 1)))).toEqual(counts);
    },
  );
});
