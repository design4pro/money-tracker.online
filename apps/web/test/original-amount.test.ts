import { describe, expect, it } from 'vitest';
import { originalFromRate, originalPair } from '~/lib/original-amount';

describe('originalFromRate', () => {
  it('converts the amount at the rate, rounded half-up to the currency’s decimals', () => {
    // 10 × 0.2345 = 2.345, exactly half: up. (Binary floating point would give 2.34.)
    expect(originalFromRate('10', '0.2345', 2)).toBe('2.35');
    expect(originalFromRate('10', '0.2344', 2)).toBe('2.34');
    expect(originalFromRate('1.005', '1', 2)).toBe('1.01');
  });

  it('follows the currency’s decimals, with trailing zeros', () => {
    expect(originalFromRate('10', '150.25', 0)).toBe('1503');
    expect(originalFromRate('10', '0.30712', 3)).toBe('3.071');
    expect(originalFromRate('100', '0.5', 2)).toBe('50.00');
  });

  it('never writes an exponent', () => {
    expect(originalFromRate('1', '0.000000012', 8)).toBe('0.00000001');
    expect(originalFromRate('10000000000000000000000', '1', 2)).toBe('10000000000000000000000.00');
  });

  it('gives nothing for an amount that is not a positive decimal', () => {
    for (const amount of ['', 'abc', '0', '-5']) expect(originalFromRate(amount, '2', 2)).toBeNull();
  });
});

describe('originalPair', () => {
  it('sends both trimmed, or both null when both are empty', () => {
    expect(originalPair('EUR', ' 42.50 ')).toEqual({ originalCurrencyCode: 'EUR', originalAmount: '42.50' });
    expect(originalPair('', '  ')).toEqual({ originalCurrencyCode: null, originalAmount: null });
  });

  it('is nothing with only one of the two', () => {
    expect(originalPair('EUR', '')).toBeNull();
    expect(originalPair('', '42.50')).toBeNull();
  });
});
