import Big from 'big.js';

import { ConcurrencyError, NotFoundError } from './errors';

const MAX_ATTEMPTS = 50;

/** Diagnostic counters, read by tests: with a Durable Object in front, attempts must equal writes. */
export const ledgerStats = { attempts: 0, writes: 0 };

export interface AccountState {
  userId: string;
  currencyCode: string;
  currentBalance: Big;
  refCurrentBalance: Big;
  version: number;
}

export async function readAccount(db: D1Database, accountId: string, userId: string): Promise<AccountState> {
  const row = await db
    .prepare(
      `SELECT user_id, currency_code, current_balance, ref_current_balance, version
       FROM accounts WHERE id = ? AND user_id = ?`,
    )
    .bind(accountId, userId)
    .first<{
      user_id: string;
      currency_code: string;
      current_balance: string;
      ref_current_balance: string;
      version: number;
    }>();
  if (!row) throw new NotFoundError(`account ${accountId}`);
  return {
    userId: row.user_id,
    currencyCode: row.currency_code,
    currentBalance: new Big(row.current_balance),
    refCurrentBalance: new Big(row.ref_current_balance),
    version: row.version,
  };
}

/**
 * Statement 1 of every balance write. Moves both balances only if nobody changed the account since it was read;
 * every follow-up statement of the batch starts with `WHERE changes() = 1`, so a lost race writes nothing.
 */
export function casBalances(
  db: D1Database,
  p: { accountId: string; userId: string; current: Big; refCurrent: Big; expectedVersion: number },
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE accounts
       SET current_balance = ?, ref_current_balance = ?, version = version + 1,
           updated_at = unixepoch('subsec') * 1000
       WHERE id = ? AND user_id = ? AND version = ?`,
    )
    .bind(p.current.toFixed(), p.refCurrent.toFixed(), p.accountId, p.userId, p.expectedVersion);
}

export interface CasPlan {
  /** Balance deltas to apply to the account. */
  delta: Big;
  refDelta: Big;
  /** Statements run after the CAS in the same batch; each must be guarded with `WHERE changes() = 1`. */
  followUps: D1PreparedStatement[];
}

/** Reads the account, builds a plan from it and commits it atomically, retrying when the CAS is lost. */
export async function withCas(
  db: D1Database,
  p: { accountId: string; userId: string; plan: (account: AccountState) => CasPlan },
): Promise<void> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    ledgerStats.attempts++;
    const account = await readAccount(db, p.accountId, p.userId);
    const plan = p.plan(account);
    const results = await db.batch([
      casBalances(db, {
        accountId: p.accountId,
        userId: p.userId,
        current: account.currentBalance.plus(plan.delta),
        refCurrent: account.refCurrentBalance.plus(plan.refDelta),
        expectedVersion: account.version,
      }),
      ...plan.followUps,
    ]);
    if (results[0]!.meta.changes === 1) {
      ledgerStats.writes++;
      return;
    }
  }
  throw new ConcurrencyError(`account ${p.accountId}: gave up after ${MAX_ATTEMPTS} attempts`);
}
