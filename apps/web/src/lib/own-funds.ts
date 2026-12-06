import Big from 'big.js';

import type { AccountDto } from '@mt/shared';

/**
 * The balance less the credit limit, when `include` is on and the limit is above 0: the user's own money on an
 * account whose balance is entered as the credit still available. Otherwise the balance itself.
 */
export function ownFunds(balance: string, creditLimit: string, include: boolean): string {
  const limit = new Big(creditLimit);
  return include && limit.gt(0) ? new Big(balance).minus(limit).toFixed() : balance;
}

/**
 * The account as the lists show it: its balance and base-currency balance as own funds. The same object when
 * nothing changes.
 */
export function withOwnFunds(account: AccountDto, include: boolean): AccountDto {
  if (!include || new Big(account.creditLimit).lte(0)) return account;
  return {
    ...account,
    currentBalance: ownFunds(account.currentBalance, account.creditLimit, true),
    refCurrentBalance: ownFunds(account.refCurrentBalance, account.refCreditLimit, true),
  };
}
