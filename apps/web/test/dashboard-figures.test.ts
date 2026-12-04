import { describe, expect, it } from 'vitest';
import { percentChange, savingsRate, sumDecimals } from '~/lib/dashboard-figures';
import { formatChangePercent } from '~/lib/format';

describe('sumDecimals', () => {
  it('adds decimal strings without floating-point error', () => {
    expect(sumDecimals(['0.1', '0.2'])).toBe('0.3');
  });

  it('gives "0" for an empty list', () => {
    expect(sumDecimals([])).toBe('0');
  });

  it('keeps every digit of 13-digit amounts', () => {
    expect(sumDecimals(['9876543210987.65', '1234567890123.45'])).toBe('11111111101111.1');
  });
});

describe('savingsRate', () => {
  it('is the net result as a share of income, rounded half up to one decimal', () => {
    expect(savingsRate('5507.30', '5237.29')).toBe(95.1);
  });

  it('is null without income', () => {
    expect(savingsRate('0', '-20')).toBeNull();
    expect(savingsRate('-10', '-20')).toBeNull();
  });

  it('is negative when more went out than came in', () => {
    expect(savingsRate('100', '-50')).toBe(-50);
  });
});

describe('percentChange', () => {
  it('compares a figure with the one before it', () => {
    expect(percentChange('260', '130')).toBe(100);
    expect(percentChange('-30', '914.5')).toBe(-103.3);
  });

  it('is null when the figure before it is 0', () => {
    expect(percentChange('50', '0')).toBeNull();
  });

  it('counts a rise from a negative figure as an improvement', () => {
    expect(percentChange('-50', '-100')).toBe(50);
  });
});

describe('formatChangePercent', () => {
  it('signs a rise with "+" and a fall with a true minus', () => {
    expect(formatChangePercent(94.7)).toBe('+94.7%');
    expect(formatChangePercent(-12)).toBe('−12%');
  });

  it('prints no sign for no change', () => {
    expect(formatChangePercent(0)).toBe('0%');
  });
});
