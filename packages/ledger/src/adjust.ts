import Big from 'big.js';

import { readAccount } from './cas';
import { ConcurrencyError } from './errors';
import { createTransaction } from './transactions';

export interface AdjustBalanceInput {
  userId: string;
  accountId: string;
  /** The balance the caller based the adjustment on; the write is refused if the account moved since. */
  expectedBalance: string;
  type: 'income' | 'expense';
  /** Unsigned difference between the wanted and the expected balance. */
  amount: string;
  refAmount: string;
  time: Date;
  note: string | null;
}

/**
 * Records the difference between an account's balance and a wanted one as an ordinary transaction, so history
 * and balances stay consistent. The caller computed the difference from `expectedBalance`; if another write
 * changed the balance in between, the difference would be wrong, so the adjustment is rejected.
 */
export async function adjustBalance(db: D1Database, input: AdjustBalanceInput): Promise<string> {
  const account = await readAccount(db, input.accountId, input.userId);
  if (!account.currentBalance.eq(new Big(input.expectedBalance))) {
    throw new ConcurrencyError('the account balance changed; reload and adjust again');
  }
  return createTransaction(db, {
    userId: input.userId,
    accountId: input.accountId,
    type: input.type,
    amount: input.amount,
    refAmount: input.refAmount,
    time: input.time,
    note: input.note,
  });
}
