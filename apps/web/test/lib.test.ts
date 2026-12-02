import { describe, expect, it } from 'vitest';
import { parseAliases } from '~/lib/aliases';
import { formatMoney } from '~/lib/money';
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
