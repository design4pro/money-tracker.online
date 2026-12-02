import { describe, expect, it } from 'vitest';

import { isValidDay, nextOccurrenceAfter, occurrenceAt, type Recurrence } from '../src';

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
