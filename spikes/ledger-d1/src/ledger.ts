import Big from 'big.js';

/**
 * Ledger spike on Cloudflare D1.
 *
 * Invariant (from upstream ledger-writers.md): for a manual account
 *   currentBalance = initialBalance + SUM(amount) over REAL rows
 * where real = is_planned = 0 AND deleted_at IS NULL.
 *
 * D1 has no interactive transactions (no BEGIN ... read ... write ... COMMIT),
 * only db.batch([...]) which runs all statements atomically. Money is TEXT
 * decimal, so the balance cannot be updated with SQL arithmetic. Pattern used:
 * optimistic compare-and-set on accounts.version, with the follow-up statement
 * of the batch guarded by changes() so a lost race writes nothing at all.
 */

export class ConcurrencyError extends Error {}
export class NotFoundError extends Error {}

const MAX_ATTEMPTS = 50;

/** Test/diagnostic counters: how many CAS attempts were needed vs. writes done. */
export const stats = { attempts: 0, writes: 0 };

interface AccountRow {
  current_balance: string;
  version: number;
}

async function readAccount(db: D1Database, accountId: string): Promise<AccountRow> {
  const row = await db
    .prepare('SELECT current_balance, version FROM accounts WHERE id = ?')
    .bind(accountId)
    .first<AccountRow>();
  if (!row) throw new NotFoundError(`account ${accountId}`);
  return row;
}

/** Statement 1 of every write: moves the balance only if nobody changed it since we read it. */
function casBalance(db: D1Database, accountId: string, next: string, expectedVersion: number) {
  return db
    .prepare(
      'UPDATE accounts SET current_balance = ?, version = version + 1 WHERE id = ? AND version = ?',
    )
    .bind(next, accountId, expectedVersion);
}

/**
 * Runs `build` against a fresh read until the CAS wins.
 * `build` returns the new balance and the statements to run AFTER the CAS statement;
 * each of them must be guarded with `WHERE changes() = 1` (see below).
 */
async function withCas(
  db: D1Database,
  accountId: string,
  build: (current: Big) => { next: Big; followUps: D1PreparedStatement[] } | null,
): Promise<boolean> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    stats.attempts++;
    const { current_balance, version } = await readAccount(db, accountId);
    const plan = build(new Big(current_balance));
    if (!plan) return false;
    const results = await db.batch([
      casBalance(db, accountId, plan.next.toFixed(), version),
      ...plan.followUps,
    ]);
    if (results[0]!.meta.changes === 1) {
      stats.writes++;
      return true;
    }
    // Lost the race: the guarded follow-ups inserted/changed nothing. Retry.
  }
  throw new ConcurrencyError(`account ${accountId}: gave up after ${MAX_ATTEMPTS} attempts`);
}

export async function createTransaction(
  db: D1Database,
  p: { id: string; accountId: string; amount: string; isPlanned?: boolean },
): Promise<void> {
  const planned = p.isPlanned ? 1 : 0;
  await withCas(db, p.accountId, (current) => ({
    next: planned ? current : current.plus(p.amount), // planned rows do not move the balance
    followUps: [
      // changes() = rows changed by the previous statement (the CAS UPDATE): 0 when the race was lost
      db
        .prepare(
          `INSERT INTO transactions (id, account_id, amount, is_planned)
           SELECT ?, ?, ?, ? WHERE changes() = 1`,
        )
        .bind(p.id, p.accountId, p.amount, planned),
    ],
  }));
}

/** Soft delete (trash): withdraws the amount of a real row from the balance. */
export async function trashTransaction(db: D1Database, id: string): Promise<void> {
  const tx = await db
    .prepare('SELECT account_id, amount, is_planned, deleted_at FROM transactions WHERE id = ?')
    .bind(id)
    .first<{ account_id: string; amount: string; is_planned: number; deleted_at: string | null }>();
  if (!tx) throw new NotFoundError(`transaction ${id}`);
  if (tx.deleted_at) return; // idempotent
  const moves = tx.is_planned === 0;
  const done = await withCas(db, tx.account_id, (current) => ({
    next: moves ? current.minus(tx.amount) : current,
    followUps: [
      db
        .prepare(
          `UPDATE transactions SET deleted_at = datetime('now')
           WHERE id = ? AND deleted_at IS NULL AND changes() = 1`,
        )
        .bind(id),
    ],
  }));
  if (!done) return;
}

/** Restore from trash: the amount of a real row counts again. */
export async function restoreTransaction(db: D1Database, id: string): Promise<void> {
  const tx = await db
    .prepare('SELECT account_id, amount, is_planned, deleted_at FROM transactions WHERE id = ?')
    .bind(id)
    .first<{ account_id: string; amount: string; is_planned: number; deleted_at: string | null }>();
  if (!tx) throw new NotFoundError(`transaction ${id}`);
  if (!tx.deleted_at) return;
  const moves = tx.is_planned === 0;
  await withCas(db, tx.account_id, (current) => ({
    next: moves ? current.plus(tx.amount) : current,
    followUps: [
      db
        .prepare(
          `UPDATE transactions SET deleted_at = NULL
           WHERE id = ? AND deleted_at IS NOT NULL AND changes() = 1`,
        )
        .bind(id),
    ],
  }));
}

/**
 * Atomic transfer between two accounts, two legs. The two CAS statements are in ONE batch,
 * and every later statement requires BOTH to have succeeded, so either everything is written or nothing.
 */
export async function createTransfer(
  db: D1Database,
  p: { fromTxId: string; toTxId: string; fromAccountId: string; toAccountId: string; amount: string },
): Promise<void> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const [from, to] = await Promise.all([
      readAccount(db, p.fromAccountId),
      readAccount(db, p.toAccountId),
    ]);
    const results = await db.batch([
      // CAS #1 also asserts the version of the OTHER account, so it only fires when both are unchanged.
      // Nothing can run between statements of a batch, so CAS #2 is then guaranteed to win.
      db
        .prepare(
          `UPDATE accounts SET current_balance = ?, version = version + 1
           WHERE id = ? AND version = ?
             AND (SELECT version FROM accounts WHERE id = ?) = ?`,
        )
        .bind(
          new Big(from.current_balance).minus(p.amount).toFixed(),
          p.fromAccountId,
          from.version,
          p.toAccountId,
          to.version,
        ),
      db
        .prepare(
          `UPDATE accounts SET current_balance = ?, version = version + 1
           WHERE id = ? AND version = ? AND changes() = 1`,
        )
        .bind(new Big(to.current_balance).plus(p.amount).toFixed(), p.toAccountId, to.version),
      db
        .prepare(`INSERT INTO transactions (id, account_id, amount) SELECT ?, ?, ? WHERE changes() = 1`)
        .bind(p.fromTxId, p.fromAccountId, new Big(p.amount).times(-1).toFixed()),
      db
        .prepare(`INSERT INTO transactions (id, account_id, amount) SELECT ?, ?, ? WHERE changes() = 1`)
        .bind(p.toTxId, p.toAccountId, p.amount),
    ]);
    if (results[0]!.meta.changes === 1) return;
    // Lost the race: statement 1 matched nothing, so every later guarded statement was a no-op. Retry.
  }
  throw new ConcurrencyError('transfer: gave up');
}

/** Invariant check used by tests (and a candidate for the nightly sweep). */
export async function checkInvariant(db: D1Database, accountId: string): Promise<{ ok: boolean; expected: string; actual: string }> {
  const acc = await db
    .prepare('SELECT initial_balance, current_balance FROM accounts WHERE id = ?')
    .bind(accountId)
    .first<{ initial_balance: string; current_balance: string }>();
  if (!acc) throw new NotFoundError(accountId);
  const { results } = await db
    .prepare('SELECT amount FROM transactions WHERE account_id = ? AND is_planned = 0 AND deleted_at IS NULL')
    .bind(accountId)
    .all<{ amount: string }>();
  const expected = results.reduce((s, r) => s.plus(r.amount), new Big(acc.initial_balance));
  return { ok: expected.eq(acc.current_balance), expected: expected.toFixed(), actual: acc.current_balance };
}
