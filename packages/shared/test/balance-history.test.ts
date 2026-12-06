import { describe, expect, it } from 'vitest';

import { balanceHistoryQuery, resolveBalanceHistoryRange } from '../src/balance-history';

describe('balanceHistoryQuery', () => {
  it('accepts no params, a range and an account', () => {
    expect(balanceHistoryQuery.safeParse({}).success).toBe(true);
    expect(balanceHistoryQuery.safeParse({ from: '2026-02-01', to: '2026-02-28', accountId: 'abc' }).success).toBe(
      true,
    );
    expect(balanceHistoryQuery.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success).toBe(true);
  });

  it('refuses an impossible day, a reversed range, more than 366 days and an empty account id', () => {
    expect(balanceHistoryQuery.safeParse({ from: '2026-02-30' }).success).toBe(false);
    expect(balanceHistoryQuery.safeParse({ to: '2026-2-3' }).success).toBe(false);
    expect(balanceHistoryQuery.safeParse({ from: '2026-03-02', to: '2026-03-01' }).success).toBe(false);
    expect(balanceHistoryQuery.safeParse({ from: '2025-01-01', to: '2026-01-02' }).success).toBe(false);
    expect(balanceHistoryQuery.safeParse({ accountId: '' }).success).toBe(false);
  });
});

describe('resolveBalanceHistoryRange', () => {
  it('defaults to the month of today and caps a later end at today', () => {
    expect(resolveBalanceHistoryRange({}, '2026-12-06')).toEqual({ from: '2026-12-01', to: '2026-12-06' });
    expect(resolveBalanceHistoryRange({ from: '2026-12-01', to: '2026-12-31' }, '2026-12-06')).toEqual({
      from: '2026-12-01',
      to: '2026-12-06',
    });
  });

  it('takes the month of a given end as the default start', () => {
    expect(resolveBalanceHistoryRange({ to: '2026-02-15' }, '2026-12-06')).toEqual({
      from: '2026-02-01',
      to: '2026-02-15',
    });
  });

  it('keeps a start after today, which has no days', () => {
    expect(resolveBalanceHistoryRange({ from: '2026-12-20' }, '2026-12-06')).toEqual({
      from: '2026-12-20',
      to: '2026-12-06',
    });
  });

  it('refuses a range the defaults make reversed or longer than 366 days', () => {
    expect(resolveBalanceHistoryRange({ from: '2024-01-01' }, '2026-12-06')).toBeNull();
    expect(resolveBalanceHistoryRange({ to: '2026-02-15', from: '2026-03-01' }, '2026-12-06')).toBeNull();
  });
});
