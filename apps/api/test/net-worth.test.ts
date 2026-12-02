import { describe, expect, it } from 'vitest';

import { netWorthAt } from '../src/lib/net-worth';

const account = (id: string, initial: string, created: string) => ({
  id,
  refInitialBalance: initial,
  createdAt: new Date(`${created}T10:00:00Z`),
});

describe('netWorthAt', () => {
  const accounts = [account('a', '100', '2026-01-01'), account('b', '50', '2026-02-10')];
  const balances = [
    { accountId: 'a', date: '2026-01-20', amount: '80' },
    { accountId: 'a', date: '2026-03-05', amount: '130.5' },
  ];

  it('uses the latest balance on or before each day and the initial balance before the first transaction', () => {
    expect(netWorthAt(accounts, balances, ['2026-01-10', '2026-01-31', '2026-03-05', '2026-03-31'])).toEqual([
      '100',
      '80',
      '180.5',
      '180.5',
    ]);
  });

  it('does not count an account before it existed, and does not depend on the order of the days', () => {
    expect(netWorthAt(accounts, balances, ['2026-03-31', '2026-02-09', '2026-02-10'])).toEqual(['180.5', '80', '130']);
  });

  it('counts an account created later as soon as it has a transaction', () => {
    const late = [account('c', '10', '2026-06-01')];
    expect(netWorthAt(late, [{ accountId: 'c', date: '2026-02-01', amount: '25' }], ['2026-02-28'])).toEqual(['25']);
    expect(netWorthAt(late, [], ['2026-02-28'])).toEqual(['0']);
  });
});
