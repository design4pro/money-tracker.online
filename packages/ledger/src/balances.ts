import Big from 'big.js';

import { NotFoundError } from './errors';

/** Rows per INSERT: 3 bound values each, below D1's limit of 100 bound parameters per statement. */
const ROWS_PER_INSERT = 30;

/**
 * Rebuilds the `balances` history of one account from its real transactions.
 * One row per UTC day that has at least one real transaction: the end-of-day balance in the base currency.
 * Reads of "the balance on day D" use the latest row on or before D (or `ref_initial_balance` before the first).
 *
 * The rebuild is derived data and idempotent: it is a separate batch after the ledger write, so a failure
 * between the two leaves a stale history that the next rebuild (or a sweep) heals, never a wrong balance.
 */
export async function rebuildBalances(db: D1Database, p: { accountId: string; userId: string }): Promise<void> {
  const account = await db
    .prepare('SELECT ref_initial_balance FROM accounts WHERE id = ? AND user_id = ?')
    .bind(p.accountId, p.userId)
    .first<{ ref_initial_balance: string }>();
  if (!account) throw new NotFoundError(`account ${p.accountId}`);

  const { results } = await db
    .prepare(
      `SELECT strftime('%Y-%m-%d', time / 1000, 'unixepoch') AS day, type, ref_amount
       FROM transactions
       WHERE account_id = ? AND is_planned = 0 AND deleted_at IS NULL
       ORDER BY time, id`,
    )
    .bind(p.accountId)
    .all<{ day: string; type: 'income' | 'expense'; ref_amount: string }>();

  const endOfDay = new Map<string, Big>();
  let running = new Big(account.ref_initial_balance);
  for (const row of results) {
    const amount = new Big(row.ref_amount);
    running = row.type === 'income' ? running.plus(amount) : running.minus(amount);
    endOfDay.set(row.day, running);
  }

  const days = [...endOfDay.entries()];
  const statements = [db.prepare('DELETE FROM balances WHERE account_id = ?').bind(p.accountId)];
  for (let i = 0; i < days.length; i += ROWS_PER_INSERT) {
    const chunk = days.slice(i, i + ROWS_PER_INSERT);
    const values = chunk.map(() => '(?, ?, ?)').join(', ');
    const params = chunk.flatMap(([day, amount]) => [p.accountId, day, amount.toFixed()]);
    statements.push(db.prepare(`INSERT INTO balances (account_id, date, amount) VALUES ${values}`).bind(...params));
  }
  await db.batch(statements);
}
