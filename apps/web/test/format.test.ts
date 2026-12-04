import { describe, expect, it } from 'vitest';
import {
  amountForInput,
  formatCount,
  formatDate,
  formatDayMonth,
  formatMoney,
  formatPercent,
  MINUS,
  negate,
  NO_AMOUNT,
} from '~/lib/format';

/** Intl puts a no-break space between the code and the figure. */
const nb = (text: string) => text.replace(/ /g, ' ');

describe('formatMoney', () => {
  it('shows the ISO code before the figure, for every currency', () => {
    expect(formatMoney({ amount: '1234.5', currency: 'USD' })).toBe(nb('USD 1,234.50'));
    expect(formatMoney({ amount: '12850', currency: 'PLN' })).toBe(nb('PLN 12,850.00'));
    expect(formatMoney({ amount: '43', currency: 'EUR' })).toBe(nb('EUR 43.00'));
  });

  it('groups four-digit amounts too', () => {
    expect(formatMoney({ amount: '1460.27', currency: 'PLN' })).toBe(nb('PLN 1,460.27'));
  });

  it('uses a true minus sign and never shows a negative zero', () => {
    expect(formatMoney({ amount: '-2014.64', currency: 'USD' })).toBe(`${MINUS}${nb('USD 2,014.64')}`);
    expect(formatMoney({ amount: '-0.00', currency: 'USD' })).toBe(nb('USD 0.00'));
  });

  it('adds a plus to positive changes only when asked', () => {
    expect(formatMoney({ amount: '12.5', currency: 'USD', sign: 'always' })).toBe(`+${nb('USD 12.50')}`);
    expect(formatMoney({ amount: '-12.5', currency: 'USD', sign: 'always' })).toBe(`${MINUS}${nb('USD 12.50')}`);
    expect(formatMoney({ amount: '0', currency: 'USD', sign: 'always' })).toBe(nb('USD 0.00'));
  });

  it('keeps precision beyond a double', () => {
    expect(formatMoney({ amount: '12345678901234567.89', currency: 'USD' })).toContain('12,345,678,901,234,567.89');
  });

  it('follows the decimals of the currency', () => {
    expect(formatMoney({ amount: '1500', currency: 'JPY' })).toBe(nb('JPY 1,500'));
  });

  it('shows the largest amounts the ledger stores, to the cent', () => {
    expect(formatMoney({ amount: '9999999999999.99', currency: 'USD' })).toBe(nb('USD 9,999,999,999,999.99'));
    expect(formatMoney({ amount: '-9999999999999.99', currency: 'USD' })).toBe(
      `${MINUS}${nb('USD 9,999,999,999,999.99')}`,
    );
  });

  it('rounds to three decimals for KWD', () => {
    expect(formatMoney({ amount: '1.2345', currency: 'KWD' })).toBe(nb('KWD 1.235'));
    expect(formatMoney({ amount: '-1234.5', currency: 'KWD' })).toBe(`${MINUS}${nb('KWD 1,234.500')}`);
  });

  it('decides the sign after rounding, so an amount below the smallest unit is a plain zero', () => {
    expect(formatMoney({ amount: '-0.004', currency: 'USD' })).toBe(nb('USD 0.00'));
    expect(formatMoney({ amount: '0.004', currency: 'USD', sign: 'always' })).toBe(nb('USD 0.00'));
    expect(formatMoney({ amount: '-0.005', currency: 'USD' })).toBe(`${MINUS}${nb('USD 0.01')}`);
  });

  it('shows a dash for input that is not a decimal', () => {
    expect(formatMoney({ amount: 'abc', currency: 'USD' })).toBe(NO_AMOUNT);
    expect(formatMoney({ amount: '', currency: 'BTC!' })).toBe(NO_AMOUNT);
  });

  it('with `exact`, keeps every written decimal, padded to the currency, as the field holds it', () => {
    expect(formatMoney({ amount: '1400.125', currency: 'PLN', exact: true })).toBe(nb('PLN 1,400.125'));
    expect(formatMoney({ amount: '430', currency: 'PLN', exact: true })).toBe(nb('PLN 430.00'));
    expect(formatMoney({ amount: '987654321098.765', currency: 'PLN', exact: true })).toBe(
      nb('PLN 987,654,321,098.765'),
    );
    expect(formatMoney({ amount: '0.123456789012345678', currency: 'USD', exact: true })).toBe(
      nb('USD 0.123456789012345678'),
    );
    expect(formatMoney({ amount: '-1234.5', currency: 'JPY', exact: true })).toBe(`${MINUS}${nb('JPY 1,234.5')}`);
    expect(formatMoney({ amount: '0.10', currency: 'BTC!', exact: true })).toBe(nb('BTC! 0.10'));
    expect(formatMoney({ amount: 'abc', currency: 'USD', exact: true })).toBe(NO_AMOUNT);
    for (const amount of ['1400.125', '430', '987654321098.765', '0.5', '12345678901.23']) {
      const shown = formatMoney({ amount, currency: 'PLN', exact: true }).replace(/^PLN\u00a0/, '');
      expect(shown.replaceAll(',', '')).toBe(amountForInput(amount, 'PLN'));
    }
  });

  it('keeps every decimal of a non-ISO code, in the same layout', () => {
    expect(formatMoney({ amount: '0.00012345', currency: 'BTC!' })).toBe(nb('BTC! 0.00012345'));
    expect(formatMoney({ amount: '-1234.5', currency: 'BTC!' })).toBe(`${MINUS}${nb('BTC! 1,234.5')}`);
  });
});

describe('negate', () => {
  it('flips the sign of a decimal string', () => {
    expect(negate('12.50')).toBe('-12.50');
    expect(negate('-12.50')).toBe('12.50');
    expect(negate('+3')).toBe('-3');
  });
});

describe('formatPercent', () => {
  it('formats whole-number percents with one decimal at most', () => {
    expect(formatPercent(99.8)).toBe('99.8%');
    expect(formatPercent(0.1)).toBe('0.1%');
    expect(formatPercent(40)).toBe('40%');
    expect(formatPercent('12.5')).toBe('12.5%');
  });
});

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(1204)).toBe('1,204');
  });
});

describe('formatDayMonth', () => {
  it('shows the day and the short month, with no year', () => {
    expect(formatDayMonth('2026-12-19')).toBe('19 Dec');
    expect(formatDayMonth('2027-01-03')).toBe('3 Jan');
  });
});

describe('formatDate', () => {
  it('shows one date format for days and timestamps', () => {
    expect(formatDate('2026-12-02')).toBe('2 Dec 2026');
    expect(formatDate('2026-12-02T12:00:00.000Z')).toBe('2 Dec 2026');
  });

  it('returns text it cannot read unchanged', () => {
    expect(formatDate('soon')).toBe('soon');
  });
});

describe('amountForInput', () => {
  it("pads a stored amount to the currency's decimals, as a plain decimal", () => {
    expect(amountForInput('430', 'PLN')).toBe('430.00');
    expect(amountForInput('2340.1', 'PLN')).toBe('2340.10');
    expect(amountForInput('1.5', 'KWD')).toBe('1.500');
    expect(amountForInput('500', 'JPY')).toBe('500');
  });

  it('keeps extra decimals, custom codes and text it cannot read', () => {
    expect(amountForInput('0.123', 'USD')).toBe('0.123');
    expect(amountForInput('0.00012', 'BTC')).toBe('0.00012');
    expect(amountForInput('abc', 'USD')).toBe('abc');
  });
});
