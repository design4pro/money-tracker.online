import Big from 'big.js';

import { signedAmount, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { readAccount } from './cas';
import { ConcurrencyError } from './errors';

export interface ApplyRevalueInput {
  userId: string;
  accountId: string;
  /** The opening balance in the (new) base currency. */
  refInitialBalance: string;
  /** The credit limit in the (new) base currency. */
  refCreditLimit: string;
  /** New base-currency value by transaction id; rows that are not listed keep their value. */
  refAmounts: Record<string, string>;
  /** Ids sent per statement; defaults to `REVALUE_CHUNK_SIZE`. Exposed so tests can cross a chunk boundary. */
  chunkSize?: number;
}

/** About 500 KB of JSON per statement at 50 bytes an entry, far below D1's 2 MB limit on a bound string. */
export const REVALUE_CHUNK_SIZE = 10_000;

interface Row {
  id: string;
  type: TransactionType;
  ref_amount: string;
  is_planned: number;
  deleted_at: number | null;
}

/**
 * Rewrites one account's base-currency values: the listed transactions, the opening balance, the credit limit, the
 * running balance and the balance history; amounts in the account's own currency stay. Safe to repeat. Runs inside
 * the user's ledger writer and throws `ConcurrencyError` if the account's `version` changed meanwhile.
 */
export async function applyRevalue(db: D1Database, input: ApplyRevalueInput): Promise<void> {
  const account = await readAccount(db, input.accountId, input.userId);
  const { results: rows } = await db
    .prepare(
      `SELECT id, type, ref_amount, is_planned, deleted_at FROM transactions WHERE account_id = ? AND user_id = ?`,
    )
    .bind(input.accountId, input.userId)
    .all<Row>();

  // One statement per chunk, all in one batch: the call count stays constant and no bound string nears D1's 2 MB
  // limit. json_each yields one row per id with its new value as text.
  const entries = Object.entries(input.refAmounts);
  const size = Math.max(1, input.chunkSize ?? REVALUE_CHUNK_SIZE);
  const update = db.prepare(
    `UPDATE transactions SET ref_amount = j.value
     FROM json_each(?) AS j
     WHERE transactions.id = j.key AND transactions.account_id = ? AND transactions.user_id = ?`,
  );
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < entries.length; i += size) {
    statements.push(
      update.bind(JSON.stringify(Object.fromEntries(entries.slice(i, i + size))), input.accountId, input.userId),
    );
  }
  if (statements.length > 0) await db.batch(statements);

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
