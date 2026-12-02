import { describe, expect, it } from 'vitest';

import { allocateBalances, type GoalLink } from '../src/lib/goal-allocation';

const fixed = (goalId: string, fixedAmount: string, accountId = 'a'): GoalLink => ({
  goalId,
  accountId,
  sharePercent: null,
  fixedAmount,
});
const share = (goalId: string, sharePercent: string, accountId = 'a'): GoalLink => ({
  goalId,
  accountId,
  sharePercent,
  fixedAmount: null,
});
const toObject = (map: Map<string, { toFixed(): string }>) =>
  Object.fromEntries([...map].map(([key, value]) => [key, value.toFixed()]));

describe('allocateBalances', () => {
  it('takes fixed amounts in the given order, each capped by what is left', () => {
    const result = allocateBalances(new Map([['a', '50']]), [fixed('g1', '30'), fixed('g2', '30'), fixed('g3', '30')]);
    expect(toObject(result)).toEqual({ 'g1|a': '30', 'g2|a': '20', 'g3|a': '0' });
  });

  it('splits only the remainder by share, exactly, without float error', () => {
    const result = allocateBalances(new Map([['a', '100.10']]), [
      fixed('g1', '0.10'),
      share('g2', '33.33'),
      share('g3', '66.67'),
    ]);
    expect(toObject(result)).toEqual({ 'g1|a': '0.1', 'g2|a': '33.33', 'g3|a': '66.67' });
  });

  it('gives nothing from a negative or unknown balance and keeps accounts apart', () => {
    const result = allocateBalances(
      new Map([
        ['a', '-20'],
        ['b', '10'],
      ]),
      [share('g1', '100', 'a'), share('g1', '50', 'b'), share('g1', '100', 'c')],
    );
    expect(toObject(result)).toEqual({ 'g1|a': '0', 'g1|b': '5', 'g1|c': '0' });
  });
});
