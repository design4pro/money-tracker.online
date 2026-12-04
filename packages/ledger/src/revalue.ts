import Big from 'big.js';

import { signedAmount, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { readAccount } from './cas';
import { ConcurrencyError } from './errors';

/** Statements per D1 batch, kept well under the platform's limit. */
const UPDATES_PER_BATCH = 90;

export interface ApplyRevalueInput {
  userId: string;
  accountId: string;
  /** The opening balance in the (new) base currency. */
  refInitialBalance: string;
  /** The credit limit in the (new) base currency. */
  refCreditLimit: string;
  /** New base-currency value by transaction id; rows that are not listed keep their value. */
  refAmounts: Record<string, string>;
}

interface Row {
  id: string;
  type: TransactionType;
  ref_amount: string;
  is_planned: number;
  deleted_at: number | null;
}

/**
 * Rewrites the base-currency mirror of one account: every listed transaction, the opening balance, the credit
 * limit, the running base-currency balance (opening balance plus the real rows) and the balance history. The account's own currency
 * amounts are never touched. Safe to repeat; it must run inside the user's ledger writer so nothing interleaves,
 * and it refuses if the account changed anyway.
 */
export async function applyRevalue(db: D1Database, input: ApplyRevalueInput): Promise<void> {
  const account = await readAccount(db, input.accountId, input.userId);
  const { results: rows } = await db
    .prepare(
      `SELECT id, type, ref_amount, is_planned, deleted_at FROM transactions WHERE account_id = ? AND user_id = ?`,
    )
    .bind(input.accountId, input.userId)
    .all<Row>();

  const changed = rows.filter((row) => input.refAmounts[row.id] !== undefined);
  for (let i = 0; i < changed.length; i += UPDATES_PER_BATCH) {
    await db.batch(
      changed
        .slice(i, i + UPDATES_PER_BATCH)
        .map((row) =>
          db
            .prepare('UPDATE transactions SET ref_amount = ? WHERE id = ? AND account_id = ? AND user_id = ?')
            .bind(input.refAmounts[row.id]!, row.id, input.accountId, input.userId),
        ),
    );
  }

  const refCurrent = rows
    .filter((row) => row.is_planned === 0 && row.deleted_at === null)
    .reduce(
      (sum, row) => sum.plus(signedAmount(row.type, input.refAmounts[row.id] ?? row.ref_amount)),
      new Big(input.refInitialBalance),
    );

  const result = await db
    .prepare(
      `UPDATE accounts
       SET ref_initial_balance = ?, ref_current_balance = ?, ref_credit_limit = ?, version = version + 1,
           updated_at = unixepoch('subsec') * 1000
       WHERE id = ? AND user_id = ? AND version = ?`,
    )
    .bind(
      input.refInitialBalance,
      refCurrent.toFixed(),
      input.refCreditLimit,
      input.accountId,
      input.userId,
      account.version,
    )
    .run();
  if (result.meta.changes !== 1)
    throw new ConcurrencyError(`account ${input.accountId} changed during the revaluation`);

  await rebuildBalances(db, { accountId: input.accountId, userId: input.userId });
}
