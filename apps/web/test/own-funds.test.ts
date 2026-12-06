import { describe, expect, it } from 'vitest';
import { ownFunds, withOwnFunds } from '~/lib/own-funds';

import type { AccountDto } from '@mt/shared';

const card: AccountDto = {
  id: 'card',
  name: 'Card',
  category: 'credit-card',
  status: 'active',
  currencyCode: 'EUR',
  initialBalance: '0',
  currentBalance: '1200.25',
  refCurrentBalance: '5000',
  creditLimit: '1000',
  refCreditLimit: '4200.1',
  excludeFromStats: false,
};

describe('ownFunds', () => {
  it('subtracts the limit when on, exactly', () => {
    expect(ownFunds('1200.25', '1000', true)).toBe('200.25');
    expect(ownFunds('0.3', '0.1', true)).toBe('0.2');
    expect(ownFunds('-50', '1000', true)).toBe('-1050');
  });

  it('keeps the balance when off, or when the account has no limit', () => {
    expect(ownFunds('1200.25', '1000', false)).toBe('1200.25');
    expect(ownFunds('1200.25', '0', true)).toBe('1200.25');
  });
});

describe('withOwnFunds', () => {
  it('replaces the balance and its base-currency mirror with the own funds of an account with a limit', () => {
    expect(withOwnFunds(card, true)).toEqual({ ...card, currentBalance: '200.25', refCurrentBalance: '799.9' });
  });

  it('returns the account itself when off or without a limit', () => {
    expect(withOwnFunds(card, false)).toBe(card);
    const plain = { ...card, creditLimit: '0', refCreditLimit: '0' };
    expect(withOwnFunds(plain, true)).toBe(plain);
  });
});
