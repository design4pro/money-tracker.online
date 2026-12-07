import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import { accountsWorthOn, dailyNetWorth, netWorthAt } from '../src/lib/net-worth';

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

describe('dailyNetWorth', () => {
  const accounts = [account('a', '100', '2026-01-01'), account('b', '50', '2026-02-10')];
  const balances = [
    { accountId: 'a', date: '2026-01-20', amount: '80' },
    { accountId: 'a', date: '2026-03-05', amount: '130.5' },
  ];
  const totals = (from: string, to: string, subtract = false, accs = accounts, rows = balances) =>
    dailyNetWorth(accs, rows, from, to, subtract);

  it('carries a balance over a gap and returns one point per day, oldest first', () => {
    expect(totals('2026-01-19', '2026-01-22').days).toEqual([
      { date: '2026-01-19', balance: '100' },
      { date: '2026-01-20', balance: '80' },
      { date: '2026-01-21', balance: '80' },
      { date: '2026-01-22', balance: '80' },
    ]);
  });

  it('takes the opening from the end of the day before the first day', () => {
    const { opening, days } = totals('2026-01-20', '2026-01-20');
    expect(opening).toBe('100');
    expect(days).toEqual([{ date: '2026-01-20', balance: '80' }]);
    expect(totals('2026-03-05', '2026-03-05').opening).toBe('130');
  });

  it('counts an account from its creation day, or from its first row when that is earlier', () => {
    expect(totals('2026-02-09', '2026-02-10').days.map((d) => d.balance)).toEqual(['80', '130']);
    const early = [{ accountId: 'b', date: '2026-02-01', amount: '7' }];
    expect(totals('2026-02-01', '2026-02-01', false, [accounts[1]!], early).days).toEqual([
      { date: '2026-02-01', balance: '7' },
    ]);
  });

  it('gives initial balances for an empty history and nothing for an empty range', () => {
    expect(totals('2026-02-10', '2026-02-10', false, accounts, []).days).toEqual([
      { date: '2026-02-10', balance: '150' },
    ]);
    expect(totals('2026-02-10', '2026-02-09')).toEqual({ opening: '80', days: [] });
  });

  it('subtracts the current credit limit on every day an account counts', () => {
    const card = { ...account('card', '1200', '2026-01-01'), refCreditLimit: '1000' };
    expect(totals('2026-01-01', '2026-01-02', true, [card], []).days.map((d) => d.balance)).toEqual(['200', '200']);
    expect(totals('2026-01-01', '2026-01-02', true, [card], []).opening).toBe('0');
  });

  it('sums exactly', () => {
    const exact = [account('x', '0.1', '2026-01-01'), account('y', '0.2', '2026-01-01')];
    expect(totals('2026-01-01', '2026-01-01', false, exact, []).days[0]!.balance).toBe('0.3');
  });

  it('equals netWorthAt on every day of a fixture', () => {
    const { days } = totals('2026-01-01', '2026-03-31');
    expect(days.map((d) => d.balance)).toEqual(
      netWorthAt(
        accounts,
        balances,
        days.map((d) => d.date),
      ),
    );
  });
});

describe('accountsWorthOn', () => {
  const card = { ...account('card', '1200', '2026-01-01'), refCreditLimit: '1000' };
  const accounts = [account('a', '100', '2026-01-01'), account('b', '50', '2026-02-10'), card];
  const balances = [
    { accountId: 'a', date: '2026-01-20', amount: '80' },
    { accountId: 'a', date: '2026-03-05', amount: '130.5' },
    { accountId: 'card', date: '2026-02-01', amount: '900.5' },
  ];

  it('gives each account that exists on the day its balance at the end of it, the initial balance before any row', () => {
    expect(accountsWorthOn(accounts, balances, '2026-01-10')).toEqual([
      { id: 'a', worth: '100' },
      { id: 'card', worth: '1200' },
    ]);
    expect(accountsWorthOn(accounts, balances, '2026-03-31')).toEqual([
      { id: 'a', worth: '130.5' },
      { id: 'b', worth: '50' },
      { id: 'card', worth: '900.5' },
    ]);
  });

  it('takes the credit limit off a limited account when asked, which can make it negative', () => {
    expect(accountsWorthOn(accounts, balances, '2026-03-31', true)).toEqual([
      { id: 'a', worth: '130.5' },
      { id: 'b', worth: '50' },
      { id: 'card', worth: '-99.5' },
    ]);
  });

  it('leaves out an account that did not exist yet', () => {
    expect(accountsWorthOn(accounts, [], '2026-02-09').map((entry) => entry.id)).toEqual(['a', 'card']);
  });

  it.each([false, true])(
    'sums to dailyNetWorth on every day of a fixture (credit limits subtracted: %s)',
    (subtract) => {
      const { days } = dailyNetWorth(accounts, balances, '2026-01-01', '2026-03-31', subtract);
      for (const day of days) {
        const sum = accountsWorthOn(accounts, balances, day.date, subtract).reduce(
          (total, entry) => total.plus(entry.worth),
          new Big(0),
        );
        expect(sum.toFixed(), day.date).toBe(day.balance);
      }
    },
  );
});
