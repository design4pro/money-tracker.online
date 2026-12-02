import { describe, expect, it } from 'vitest';
import { parseAliases } from '~/lib/aliases';
import { formatMoney } from '~/lib/money';
import { monthLabel, shiftMonth } from '~/lib/months';
import { safeRedirectPath } from '~/lib/safe-redirect';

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
