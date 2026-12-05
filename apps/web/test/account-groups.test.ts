import { describe, expect, it } from 'vitest';
import { groupAccounts, shownAccountIds } from '~/lib/account-groups';

import type { AccountDto } from '@mt/shared';

let next = 0;
function account(over: Partial<AccountDto>): AccountDto {
  next += 1;
  return {
    id: `a${next}`,
    name: `Account ${next}`,
    category: 'general',
    status: 'active',
    currencyCode: 'PLN',
    initialBalance: '0',
    currentBalance: '0',
    refCurrentBalance: '0',
    creditLimit: '0',
    refCreditLimit: '0',
    excludeFromStats: false,
    ...over,
  };
}

describe('groupAccounts', () => {
  it('gives no groups for no accounts', () => {
    expect(groupAccounts({ accounts: [], baseCurrencyCode: 'PLN', hideZero: false })).toEqual({
      groups: [],
      hiddenCount: 0,
    });
  });

  it('leaves archived accounts out', () => {
    const { groups } = groupAccounts({
      accounts: [account({ name: 'Old', status: 'archived', currentBalance: '5' }), account({ name: 'New' })],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(groups.flatMap((g) => g.accounts.map((a) => a.name))).toEqual(['New']);
  });

  it('orders groups by account type, with unknown types in "Other" last', () => {
    const { groups } = groupAccounts({
      accounts: [
        account({ category: 'mystery' }),
        account({ category: 'credit-card' }),
        account({ category: 'cash' }),
        account({ category: 'current-account' }),
      ],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(groups.map((g) => [g.key, g.label])).toEqual([
      ['cash', 'Cash'],
      ['current-account', 'Current accounts'],
      ['credit-card', 'Credit cards'],
      ['other', 'Other'],
    ]);
  });

  it('sorts accounts by name within a group', () => {
    const { groups } = groupAccounts({
      accounts: [account({ name: 'Zeta' }), account({ name: 'alpha' }), account({ name: 'Beta' })],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(groups[0]!.accounts.map((a) => a.name)).toEqual(['alpha', 'Beta', 'Zeta']);
  });

  it('sums one currency exactly, without float error', () => {
    const { groups } = groupAccounts({
      accounts: [account({ currentBalance: '0.1' }), account({ currentBalance: '0.2' })],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(groups[0]!.total).toEqual({ amount: '0.3', currency: 'PLN', approx: false });
  });

  it('counts accounts excluded from statistics', () => {
    const { groups } = groupAccounts({
      accounts: [account({ currentBalance: '10' }), account({ currentBalance: '5', excludeFromStats: true })],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(groups[0]!.total?.amount).toBe('15');
  });

  it('converts other currencies into the base currency and marks the total approximate', () => {
    const { groups } = groupAccounts({
      accounts: [
        account({ currencyCode: 'PLN', currentBalance: '100', refCurrentBalance: '999' }),
        account({ currencyCode: 'EUR', currentBalance: '10', refCurrentBalance: '43.21' }),
      ],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(groups[0]!.total).toEqual({ amount: '143.21', currency: 'PLN', approx: true });
  });

  it('sums one currency exactly when there is no base currency', () => {
    const { groups } = groupAccounts({
      accounts: [
        account({ currencyCode: 'EUR', currentBalance: '1.5' }),
        account({ currencyCode: 'EUR', currentBalance: '2' }),
      ],
      baseCurrencyCode: null,
      hideZero: false,
    });
    expect(groups[0]!.total).toEqual({ amount: '3.5', currency: 'EUR', approx: false });
  });

  it('shows no total for mixed currencies without a base currency', () => {
    const { groups } = groupAccounts({
      accounts: [account({ currencyCode: 'EUR', currentBalance: '1' }), account({ currencyCode: 'USD' })],
      baseCurrencyCode: null,
      hideZero: false,
    });
    expect(groups[0]!.total).toBeNull();
  });

  it('keeps negative totals', () => {
    const { groups } = groupAccounts({
      accounts: [
        account({ category: 'credit-card', currentBalance: '-500' }),
        account({ category: 'credit-card', currentBalance: '0' }),
      ],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(groups[0]!.total?.amount).toBe('-500');
  });

  describe('hideZero', () => {
    const accounts = [
      account({ category: 'cash', name: 'Wallet', currentBalance: '25' }),
      account({ category: 'cash', name: 'Jar', currentBalance: '0.00' }),
      account({ category: 'saving', name: 'Empty', currentBalance: '0' }),
    ];

    it('drops zero accounts and the groups they leave empty, and counts them', () => {
      const { groups, hiddenCount } = groupAccounts({ accounts, baseCurrencyCode: 'PLN', hideZero: true });
      expect(groups.map((g) => g.key)).toEqual(['cash']);
      expect(groups[0]!.accounts.map((a) => a.name)).toEqual(['Wallet']);
      expect(hiddenCount).toBe(2);
    });

    it('leaves totals unchanged', () => {
      const shown = groupAccounts({ accounts, baseCurrencyCode: 'PLN', hideZero: false });
      const hidden = groupAccounts({ accounts, baseCurrencyCode: 'PLN', hideZero: true });
      expect(hidden.groups[0]!.total).toEqual(shown.groups[0]!.total);
      expect(shown.hiddenCount).toBe(0);
    });
  });
});

describe('shownAccountIds', () => {
  it('lists every account while all groups are open', () => {
    const { groups } = groupAccounts({
      accounts: [
        account({ id: 'c1', category: 'cash' }),
        account({ id: 'k1', category: 'credit-card' }),
        account({ id: 'c2', category: 'cash' }),
      ],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(shownAccountIds(groups, []).sort()).toEqual(['c1', 'c2', 'k1']);
  });

  it('leaves out the accounts of a closed group', () => {
    const { groups } = groupAccounts({
      accounts: [account({ id: 'c1', category: 'cash' }), account({ id: 'k1', category: 'credit-card' })],
      baseCurrencyCode: 'PLN',
      hideZero: false,
    });
    expect(shownAccountIds(groups, ['cash'])).toEqual(['k1']);
  });

  it('leaves out zero-balance accounts hidden by "Hide zero balances"', () => {
    const { groups } = groupAccounts({
      accounts: [
        account({ id: 'c1', category: 'cash', currentBalance: '0' }),
        account({ id: 'c2', category: 'cash', currentBalance: '5' }),
      ],
      baseCurrencyCode: 'PLN',
      hideZero: true,
    });
    expect(shownAccountIds(groups, [])).toEqual(['c2']);
  });

  it('gives no ids for no groups', () => {
    expect(shownAccountIds([], [])).toEqual([]);
  });
});
