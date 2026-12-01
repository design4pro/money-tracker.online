import Big from 'big.js';

import { NotFoundError } from './errors';

export interface InvariantReport {
  ok: boolean;
  expected: { current: string; refCurrent: string };
  actual: { current: string; refCurrent: string };
}

/**
 * Checks `currentBalance = initialBalance + SUM(signed amount of real rows)`, in the account's currency and in
 * the base currency. Real rows are not planned and not trashed. Used by tests and by a future sweep.
 */
export async function checkInvariant(db: D1Database, p: { accountId: string }): Promise<InvariantReport> {
  const account = await db
    .prepare(
      `SELECT initial_balance, ref_initial_balance, current_balance, ref_current_balance
       FROM accounts WHERE id = ?`,
    )
    .bind(p.accountId)
    .first<Record<'initial_balance' | 'ref_initial_balance' | 'current_balance' | 'ref_current_balance', string>>();
  if (!account) throw new NotFoundError(`account ${p.accountId}`);

  const { results } = await db
    .prepare(
      `SELECT type, amount, ref_amount FROM transactions
       WHERE account_id = ? AND is_planned = 0 AND deleted_at IS NULL`,
    )
    .bind(p.accountId)
    .all<{ type: 'income' | 'expense'; amount: string; ref_amount: string }>();

  let current = new Big(account.initial_balance);
  let refCurrent = new Big(account.ref_initial_balance);
  for (const row of results) {
    const sign = row.type === 'income' ? 1 : -1;
    current = current.plus(new Big(row.amount).times(sign));
    refCurrent = refCurrent.plus(new Big(row.ref_amount).times(sign));
  }
  return {
    ok: current.eq(account.current_balance) && refCurrent.eq(account.ref_current_balance),
    expected: { current: current.toFixed(), refCurrent: refCurrent.toFixed() },
    actual: { current: account.current_balance, refCurrent: account.ref_current_balance },
  };
}
