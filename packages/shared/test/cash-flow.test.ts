import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import { cashFlowQuery, savingsRate } from '../src';

describe('savingsRate', () => {
  it.each([
    ['1000', '749.7', 75],
    ['3', '1', 33.3],
    ['2000', '1', 0.1],
    ['100', '100', 100],
    ['100', '0', 0],
    ['100', '-250', -250],
    ['0', '0', null],
    ['0', '-10', null],
  ])('of income %s and net %s is %s', (income, net, rate) => {
    expect(savingsRate(new Big(income), new Big(net))).toBe(rate);
  });
});

describe('cashFlowQuery', () => {
  const range = { from: '2026-01-01', to: '2026-01-31', granularity: 'month' };

  it('splits accountIds at the commas', () => {
    expect(cashFlowQuery.parse({ ...range, accountIds: 'a,b' }).accountIds).toEqual(['a', 'b']);
    expect(cashFlowQuery.parse(range).accountIds).toBeUndefined();
  });

  it.each(['', ','])('reads accountIds "%s", which names no account, as no filter', (accountIds) => {
    expect(cashFlowQuery.parse({ ...range, accountIds }).accountIds).toBeUndefined();
  });

  it('keeps the rule that from is not after to', () => {
    expect(cashFlowQuery.safeParse({ ...range, from: '2026-02-01' }).success).toBe(false);
  });
});
