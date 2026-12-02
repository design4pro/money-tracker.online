import { describe, expect, it } from 'vitest';
import { parseAliases } from '~/lib/aliases';
import { formatMoney } from '~/lib/money';
import { monthLabel, shiftMonth } from '~/lib/months';
import { safeRedirectPath } from '~/lib/safe-redirect';
import { barPercent, largest, toSlices } from '~/lib/shares';
import { splitRemainder } from '~/lib/splits';

describe('formatMoney', () => {
  it('formats ISO currencies', () => {
    expect(formatMoney({ amount: '1234.5', currency: 'USD', locale: 'en-US' })).toBe('$1,234.50');
  });
  it('keeps precision beyond a double', () => {
    expect(formatMoney({ amount: '12345678901234567.89', currency: 'USD', locale: 'en-US' })).toContain(
      '12,345,678,901,234,567.89',
    );
  });
  it('falls back for non-ISO codes', () => {
    expect(formatMoney({ amount: '0.5', currency: 'BTC!' })).toBe('0.5 BTC!');
  });
});

describe('safeRedirectPath', () => {
  it.each([
    ['/transactions?accountId=1', '/transactions?accountId=1'],
    ['//evil.com', '/accounts'],
    ['https://evil.com', '/accounts'],
    ['/\\evil.com', '/accounts'],
    [undefined, '/accounts'],
  ])('%s', (input, expected) => expect(safeRedirectPath(input)).toBe(expected));
});

describe('parseAliases', () => {
  it('splits on commas and newlines, trims, and drops blanks and repeats', () => {
    expect(parseAliases('A, B\n C ,,A')).toEqual(['A', 'B', 'C']);
    expect(parseAliases('  ')).toEqual([]);
  });
});

describe('months', () => {
  it('shifts across year boundaries in both directions', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-05', 0)).toBe('2026-05');
    expect(shiftMonth('2026-05', 14)).toBe('2027-07');
  });

  it('names a month in UTC', () => {
    expect(monthLabel('2026-01')).toBe('January 2026');
  });
});

describe('bars', () => {
  it('gives whole percents of the largest amount, ignoring the sign', () => {
    expect(barPercent('50.5', '101')).toBe(50);
    expect(barPercent('-25', '100')).toBe(25);
    expect(barPercent('0.1', '0.3')).toBe(33);
    expect(barPercent('200', '100')).toBe(100);
  });

  it('is zero without a positive maximum', () => {
    expect(barPercent('5', '0')).toBe(0);
  });

  it('finds the largest decimal string without float error', () => {
    expect(largest(['0.1', '0.30000000000000004', '0.3'])).toBe('0.30000000000000004');
    expect(largest([])).toBe('0');
  });
});

describe('splitRemainder', () => {
  it('subtracts the typed amounts exactly and ignores blank or invalid entries', () => {
    expect(splitRemainder('10', ['4.1', '5.8'])).toBe('0.1');
    expect(splitRemainder('10', ['', 'abc', '10'])).toBe('0');
    expect(splitRemainder('10', ['12'])).toBe('-2');
  });
});

describe('toSlices', () => {
  const row = (n: number, amount: string) => ({ key: `c${n}`, label: `Category ${n}`, amount });

  it('gives each category its share of the total with one decimal', () => {
    const slices = toSlices([row(1, '200'), row(2, '100')]);
    expect(slices.map((s) => s.percent)).toEqual([66.7, 33.3]);
    expect(slices.map((s) => s.series)).toEqual([0, 1]);
  });

  it('groups the eighth and later categories into "Other"', () => {
    const slices = toSlices(Array.from({ length: 9 }, (_, i) => row(i, '10')));
    expect(slices).toHaveLength(8);
    expect(slices[7]).toMatchObject({ label: 'Other', amount: '20', series: null });
  });

  it('has no slices without spending', () => {
    expect(toSlices([])).toEqual([]);
  });
});
