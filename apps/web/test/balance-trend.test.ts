import { describe, expect, it } from 'vitest';
import { balanceCaption, changeDays, monthRange } from '~/lib/balance-trend';

import type { BalanceHistoryDto } from '@mt/shared';

const dto = (opening: string, balances: string[], from = '2026-03-01'): BalanceHistoryDto => ({
  from,
  to: '2026-03-31',
  accountId: null,
  currencyCode: 'USD',
  opening,
  points: balances.map((balance, i) => ({ date: `2026-03-${String(i + 1).padStart(2, '0')}`, balance })),
  closing: balances.at(-1) ?? opening,
  change: '0',
});

describe('changeDays', () => {
  it('lists the opening and each day whose balance differs from the day before, newest first', () => {
    expect(changeDays(dto('100', ['100', '80', '80', '130.5']))).toEqual([
      { date: '2026-03-04', balance: '130.5', opening: false },
      { date: '2026-03-02', balance: '80', opening: false },
      { date: '2026-02-28', balance: '100', opening: true },
    ]);
  });

  it('compares with big.js, so 0.30 and 0.3 tie, and keeps negative balances', () => {
    expect(changeDays(dto('0.3', ['0.30', '-0.1', '-0.10']))).toEqual([
      { date: '2026-03-02', balance: '-0.1', opening: false },
      { date: '2026-02-28', balance: '0.3', opening: true },
    ]);
  });

  it('gives the opening alone for a flat line, and the opening and the point for one point', () => {
    expect(changeDays(dto('7', ['7', '7']))).toEqual([{ date: '2026-02-28', balance: '7', opening: true }]);
    expect(changeDays(dto('7', ['9']))).toEqual([
      { date: '2026-03-01', balance: '9', opening: false },
      { date: '2026-02-28', balance: '7', opening: true },
    ]);
  });
});

describe('balanceCaption', () => {
  it('says Today for the day the data was loaded on, else the end of the month', () => {
    expect(balanceCaption({ to: '2026-03-14' }, '2026-03', '2026-03-14')).toBe('Today');
    expect(balanceCaption({ to: '2026-02-28' }, '2026-02', '2026-03-14')).toBe('End of February 2026');
  });
});

describe('monthRange', () => {
  it('spans the month, with leap days', () => {
    expect(monthRange('2026-03')).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});
