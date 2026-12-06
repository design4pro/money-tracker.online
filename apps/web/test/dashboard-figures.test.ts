import { describe, expect, it } from 'vitest';
import { percentChange, savingsRate, spendingChange, sumDecimals } from '~/lib/dashboard-figures';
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

  it('nets negative amounts, such as a refund or a debt', () => {
    expect(sumDecimals(['-0.1', '0.3'])).toBe('0.2');
    expect(sumDecimals(['-412350.75', '38000', '3120'])).toBe('-371230.75');
  });

  it('adds amounts of a currency with no decimals and of one with three', () => {
    expect(sumDecimals(['1500', '2500', '1'])).toBe('4001');
    expect(sumDecimals(['0.005', '0.010', '1.125'])).toBe('1.14');
  });

  it('adds amounts written with different numbers of decimals', () => {
    expect(sumDecimals(['1.5', '0.125', '-2'])).toBe('-0.375');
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

  it('rounds with big.js, half up, where floating point would round down', () => {
    // 0.57 / 20 × 100 is 2.85 exactly; in floating point it is 2.8499…, which rounds to 2.8.
    expect(savingsRate('20', '0.57')).toBe(2.9);
    expect(savingsRate('3', '1')).toBe(33.3);
    expect(savingsRate('3', '2')).toBe(66.7);
  });

  it('keeps the precision of 13-digit amounts', () => {
    expect(savingsRate('9876543210987.65', '4938271605493.83')).toBe(50);
    expect(savingsRate('9876543210987.65', '9876543210987.65')).toBe(100);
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

  it('is −100 when the figure fell to 0, and counts a fall into the negative past −100', () => {
    expect(percentChange('0', '250')).toBe(-100);
    expect(percentChange('-172445.52', '192622.73')).toBe(-189.5);
  });

  it('rounds with big.js, half up, where floating point would round down', () => {
    // A 0.45% rise: floating point gives 0.4499…, which rounds to 0.4.
    expect(percentChange('1.0045', '1')).toBe(0.5);
  });

  it('keeps a one-cent change on a 13-digit figure', () => {
    expect(percentChange('9876543210987.66', '9876543210987.65')).toBe(0);
    expect(percentChange('19753086421975.3', '9876543210987.65')).toBe(100);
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

describe('spendingChange', () => {
  it('is the percent against last month, one decimal, half up', () => {
    expect(spendingChange('112.5', '100')).toEqual({ percent: 12.5 });
    expect(spendingChange('80', '100')).toEqual({ percent: -20 });
    expect(spendingChange('1.0045', '1')).toEqual({ percent: 0.5 });
  });

  it('is −100% when nothing was spent this month after spending last month', () => {
    expect(spendingChange('0', '40')).toEqual({ percent: -100 });
  });

  it('is New when there was no spending last month', () => {
    expect(spendingChange('5', '0')).toEqual({ isNew: true });
  });

  it('is none when nothing was spent in either month', () => {
    expect(spendingChange('0', '0')).toBeNull();
  });
});
