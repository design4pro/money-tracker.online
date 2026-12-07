import { describe, expect, it } from 'vitest';
import {
  creditRows,
  creditTotal,
  creditUsed,
  overLimit,
  utilizationBand,
  utilizationShare,
} from '~/lib/credit-utilization';

import type { AccountDto } from '@mt/shared';

const account = (name: string, over: Partial<AccountDto> = {}): AccountDto => ({
  id: name,
  name,
  category: 'credit-card',
  status: 'active',
  currencyCode: 'USD',
  initialBalance: '0',
  currentBalance: '0',
  refCurrentBalance: '0',
  creditLimit: '1000',
  refCreditLimit: '1000',
  excludeFromStats: false,
  ...over,
});

describe('credit utilization figures', () => {
  it('uses what is below zero, and nothing for a positive balance', () => {
    expect(creditUsed('-600')).toBe('600');
    expect(creditUsed('50')).toBe('0');
    expect(creditUsed('0')).toBe('0');
  });

  it('gives the share of the limit in use, not capped, rounded half up to one decimal', () => {
    expect(utilizationShare('600', '1000')).toBe(60);
    expect(utilizationShare('1120', '1000')).toBe(112);
    expect(utilizationShare('1', '3')).toBe(33.3);
    expect(utilizationShare('2', '3')).toBe(66.7);
    expect(utilizationShare('5', '0')).toBeNull();
  });

  it('is over the limit from the amounts, not the rounded share; exactly the limit is not over', () => {
    expect(utilizationShare('999.96', '1000')).toBe(100);
    expect(overLimit('999.96', '1000')).toBe(false);
    expect(overLimit('1000', '1000')).toBe(false);
    expect(overLimit('1000.01', '1000')).toBe(true);
    expect(overLimit('5', '0')).toBe(false);
  });

  it('bands the share: below 40, below 70, then high', () => {
    expect(utilizationBand(0)).toBe('low');
    expect(utilizationBand(39.9)).toBe('low');
    expect(utilizationBand(40)).toBe('medium');
    expect(utilizationBand(69.9)).toBe('medium');
    expect(utilizationBand(70)).toBe('high');
    expect(utilizationBand(112)).toBe('high');
  });
});

describe('creditRows', () => {
  it('lists active, counted accounts with a limit, by share, highest first, then by name', () => {
    const rows = creditRows([
      account('Card', { currentBalance: '-600' }),
      account('Overdraft', { currentBalance: '-1120' }),
      account('Positive', { currentBalance: '50' }),
      account('Also positive', { currentBalance: '10' }),
      account('Archived', { status: 'archived', currentBalance: '-900' }),
      account('Excluded', { excludeFromStats: true, currentBalance: '-900' }),
      account('No limit', { creditLimit: '0', refCreditLimit: '0', currentBalance: '-900' }),
    ]);
    expect(rows.map((row) => [row.account.name, row.used, row.share, row.band])).toEqual([
      ['Overdraft', '1120', 112, 'high'],
      ['Card', '600', 60, 'medium'],
      ['Also positive', '0', 0, 'low'],
      ['Positive', '0', 0, 'low'],
    ]);
    expect(rows[0]!.available).toBe('-120');
    expect(rows[1]!.available).toBe('400');
  });
});

describe('creditTotal', () => {
  it('adds the base-currency values across currencies', () => {
    const rows = creditRows([
      account('Euro card', {
        currencyCode: 'EUR',
        currentBalance: '-100',
        refCurrentBalance: '-430',
        creditLimit: '200',
        refCreditLimit: '860',
      }),
      account('Card', { currentBalance: '-1120', refCurrentBalance: '-1120', creditLimit: '1000' }),
    ]);
    expect(creditTotal(rows)).toEqual({ used: '1550', limit: '1860', available: '310', share: 83.3, over: false });
  });

  it('goes below zero when over the limits, and has no share without a limit', () => {
    const over = creditRows([account('Card', { currentBalance: '-1120', refCurrentBalance: '-1120' })]);
    expect(creditTotal(over)).toEqual({ used: '1120', limit: '1000', available: '-120', share: 112, over: true });
    expect(creditTotal([])).toEqual({ used: '0', limit: '0', available: '0', share: null, over: false });
  });
});

describe('credit utilization with credit limits subtracted', () => {
  it('reads a positive balance as the credit still available, so used is the limit less the balance', () => {
    expect(creditUsed('400', '1000')).toBe('600');
    expect(creditUsed('1000', '1000')).toBe('0');
    expect(creditUsed('-200', '1000')).toBe('1200');
    expect(creditUsed('0.1', '0.3')).toBe('0.2');
    // More available than the limit is not a negative use.
    expect(creditUsed('1500', '1000')).toBe('0');
  });

  it('builds rows from the limit less the balance, and totals in the base currency', () => {
    const rows = creditRows(
      [
        account('Card', { currentBalance: '400', refCurrentBalance: '400', creditLimit: '1000' }),
        account('Euro card', {
          currencyCode: 'EUR',
          currentBalance: '50',
          refCurrentBalance: '215',
          creditLimit: '200',
          refCreditLimit: '860',
        }),
        account('Over', { currentBalance: '-120', refCurrentBalance: '-120', creditLimit: '1000' }),
      ],
      true,
    );
    expect(rows.map((r) => [r.account.name, r.used, r.available, r.share, r.over])).toEqual([
      ['Over', '1120', '-120', 112, true],
      ['Euro card', '150', '50', 75, false],
      ['Card', '600', '400', 60, false],
    ]);
    expect(creditTotal(rows, true)).toEqual({
      used: '2365',
      limit: '2860',
      available: '495',
      share: 82.7,
      over: false,
    });
  });
});
