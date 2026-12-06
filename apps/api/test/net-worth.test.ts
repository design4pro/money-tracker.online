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

describe('netWorthAt with credit limits subtracted', () => {
  const card = { ...account('card', '1200', '2026-01-01'), refCreditLimit: '1000' };
  const free = { ...account('free', '50', '2026-01-01'), refCreditLimit: '0' };
  const balances = [{ accountId: 'card', date: '2026-02-01', amount: '900.5' }];

  it('takes the current limit off a limited account on every day it counts', () => {
    expect(netWorthAt([card, free], balances, ['2026-01-15', '2026-02-15'], true)).toEqual(['250', '-49.5']);
  });

  it('leaves the balances alone when off, and does not count an account before it existed', () => {
    expect(netWorthAt([card, free], balances, ['2026-01-15', '2026-02-15'])).toEqual(['1250', '950.5']);
    expect(netWorthAt([{ ...card, createdAt: new Date('2026-06-01T10:00:00Z') }], [], ['2026-02-15'], true)).toEqual([
      '0',
    ]);
  });
});
