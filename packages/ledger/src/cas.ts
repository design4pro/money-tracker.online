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

/** Extra SQL condition appended to a CAS statement, such as "the rows are still as they were read". */
export interface CasGuard {
  sql: string;
  params: (string | number)[];
}

/**
 * The condition under which a CAS on `accountId` fires: the account is still at `expectedVersion` and every account
 * in `alsoRequire` is still at its version. It is a condition on `accounts` rows, usable as the WHERE of the CAS
 * itself or inside `EXISTS (SELECT 1 FROM accounts WHERE ...)` by statements placed before the CAS in a batch, where
 * it holds exactly when the CAS will fire.
 */
export function casPredicate(p: {
  accountId: string;
  userId: string;
  expectedVersion: number;
  alsoRequire?: readonly { accountId: string; version: number }[];
}): CasGuard {
  const others = p.alsoRequire ?? [];
  return {
    sql: `id = ? AND user_id = ? AND version = ?${others
      .map(() => ' AND (SELECT version FROM accounts WHERE id = ? AND user_id = ?) = ?')
      .join('')}`,
    params: [
      p.accountId,
      p.userId,
      p.expectedVersion,
      ...others.flatMap((other) => [other.accountId, p.userId, other.version]),
    ],
  };
}

/** `casPredicate` as a standalone condition for statements that do not read `accounts` themselves. */
export function whenCasHolds(p: Parameters<typeof casPredicate>[0]): CasGuard {
  const predicate = casPredicate(p);
  return { sql: `EXISTS (SELECT 1 FROM accounts WHERE ${predicate.sql})`, params: predicate.params };
}

/**
 * Holds while every account in `versions` still belongs to `userId` at the version it was read at. The versions
 * travel as one JSON object parameter expanded with `json_each`, so the statement binds 3 parameters however many
 * accounts there are, well under D1's limit of 100.
 */
export function whenVersionsHold(userId: string, versions: ReadonlyMap<string, number>): CasGuard {
  return {
    sql: `(SELECT count(*) FROM json_each(?) j
           JOIN accounts a ON a.id = j.key AND a.user_id = ? AND a.version = j.value) = ?`,
    params: [JSON.stringify(Object.fromEntries(versions)), userId, versions.size],
  };
}

/** Holds while the user has no account and no transaction at all. */
export function whenLedgerEmpty(userId: string): CasGuard {
  return {
    sql: `NOT EXISTS (SELECT 1 FROM accounts WHERE user_id = ?) AND NOT EXISTS (SELECT 1 FROM transactions WHERE user_id = ?)`,
    params: [userId, userId],
  };
}

/** What `abortUnless` raises; `isBatchAbort` recognises it. */
const ABORT_MESSAGE = /malformed JSON/i;

/**
 * A statement that makes the whole `db.batch()` fail, and so roll back, unless `guard` holds. Put it first in the
 * batch. D1 has no `RAISE` outside triggers, so the failure is provoked on purpose: `json_extract` of text that is
 * not JSON is an error that SQLite raises at run time, and a failing statement rolls back the batch.
 */
export function abortUnless(db: D1Database, guard: CasGuard): D1PreparedStatement {
  return db.prepare(`SELECT CASE WHEN NOT (${guard.sql}) THEN json_extract('abort', '$') END`).bind(...guard.params);
}

/** Whether `error`, thrown by `db.batch()`, is the failure of an `abortUnless` guard. */
export function isBatchAbort(error: unknown): boolean {
  const reason = `${(error as { message?: unknown })?.message ?? ''} ${String((error as { cause?: unknown })?.cause ?? '')}`;
  return ABORT_MESSAGE.test(reason);
}

/**
 * Statement 1 of every balance write. Moves both balances only if nobody changed the account since it was read;
 * every follow-up statement of the batch starts with `WHERE changes() = 1`, so a lost race writes nothing.
 */
export function casBalances(
  db: D1Database,
  p: {
    accountId: string;
    userId: string;
    current: Big;
    refCurrent: Big;
    expectedVersion: number;
    /** Fires only if these other accounts of the user are also still at `version` (multi-account writes). */
    alsoRequire?: readonly { accountId: string; version: number }[];
    /** Fires only if this condition holds too. */
    guard?: CasGuard;
    /** Fires only if the previous statement of the batch changed a row. */
    onlyIfPreviousChanged?: boolean;
  },
): D1PreparedStatement {
  const predicate = casPredicate(p);
  return db
    .prepare(
      `UPDATE accounts
       SET current_balance = ?, ref_current_balance = ?, version = version + 1,
           updated_at = unixepoch('subsec') * 1000
       WHERE ${predicate.sql}${p.guard ? ` AND (${p.guard.sql})` : ''}${p.onlyIfPreviousChanged ? ' AND changes() = 1' : ''}`,
    )
    .bind(p.current.toFixed(), p.refCurrent.toFixed(), ...predicate.params, ...(p.guard?.params ?? []));
}

export interface CasPlan {
  /** Balance deltas to apply to the account. */
  delta: Big;
  refDelta: Big;
  /**
   * Statements run before the CAS in the same batch. They must be guarded with `whenCasHolds` for this account and
   * version, which holds exactly when the CAS fires; `changes() = 1` is no use there.
   */
  before?: D1PreparedStatement[];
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
    const before = plan.before ?? [];
    const results = await db.batch([
      ...before,
      casBalances(db, {
        accountId: p.accountId,
        userId: p.userId,
        current: account.currentBalance.plus(plan.delta),
        refCurrent: account.refCurrentBalance.plus(plan.refDelta),
        expectedVersion: account.version,
      }),
      ...plan.followUps,
    ]);
    if (results[before.length]!.meta.changes === 1) {
      ledgerStats.writes++;
      return;
    }
  }
  throw new ConcurrencyError(`account ${p.accountId}: gave up after ${MAX_ATTEMPTS} attempts`);
}

/**
 * Commits a write that touches two accounts of one user atomically. `statements` must start with the CAS of
 * `fromId` (asserting `toId`'s version too), then the CAS of `toId` (`onlyIfPreviousChanged`), then the follow-ups.
 */
export async function withCasPair(
  db: D1Database,
  p: {
    userId: string;
    fromId: string;
    toId: string;
    statements: (from: AccountState, to: AccountState) => D1PreparedStatement[];
    /** Statements placed before the CAS; guard them with `whenCasHolds` (see `CasPlan.before`). */
    before?: (from: AccountState, to: AccountState) => D1PreparedStatement[];
  },
): Promise<void> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    ledgerStats.attempts++;
    const [from, to] = await Promise.all([readAccount(db, p.fromId, p.userId), readAccount(db, p.toId, p.userId)]);
    const before = p.before?.(from, to) ?? [];
    const results = await db.batch([...before, ...p.statements(from, to)]);
    if (results[before.length]!.meta.changes === 1) {
      ledgerStats.writes++;
      return;
    }
  }
  throw new ConcurrencyError(`accounts ${p.fromId}, ${p.toId}: gave up after ${MAX_ATTEMPTS} attempts`);
}

export interface CasSetPlan {
  /** Balance change per account id; an account with no entry still gets a CAS (it is locked, delta 0). */
  deltas: Map<string, { delta: Big; refDelta: Big }>;
  /** Extra condition on the first CAS, such as "the transfer legs are as they were read". */
  guard?: CasGuard;
  /**
   * Run after the CAS statements in the same batch. A lost race must write nothing, so each is guarded by
   * `AND changes() = 1` or by a row that only an earlier guarded follow-up writes (see `regroupLinkedLegs`, whose
   * closing cleanup of undersized groups needs no guard).
   */
  followUps: D1PreparedStatement[];
}

/**
 * Commits a write that touches several accounts of one user atomically. The first statement moves the first
 * account and asserts the version of every other account (and `guard`); each next CAS runs only if the previous
 * one changed a row; follow-ups come last. Retries when the first CAS loses. Returns `false` when the plan is
 * `null` (nothing to write), `true` once the batch committed.
 */
export async function withCasSet(
  db: D1Database,
  p: {
    userId: string;
    /** 1 to 4 account ids; duplicates are ignored. */
    accountIds: readonly string[];
    plan: (accounts: ReadonlyMap<string, AccountState>) => Promise<CasSetPlan | null>;
  },
): Promise<boolean> {
  const ids = [...new Set(p.accountIds)];
  const zero = { delta: new Big(0), refDelta: new Big(0) };
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    ledgerStats.attempts++;
    const read = await Promise.all(ids.map((id) => readAccount(db, id, p.userId)));
    const states = new Map(ids.map((id, i) => [id, read[i]!]));
    const plan = await p.plan(states);
    if (!plan) return false;
    const cas = ids.map((id, i) => {
      const state = states.get(id)!;
      const move = plan.deltas.get(id) ?? zero;
      return casBalances(db, {
        accountId: id,
        userId: p.userId,
        current: state.currentBalance.plus(move.delta),
        refCurrent: state.refCurrentBalance.plus(move.refDelta),
        expectedVersion: state.version,
        ...(i === 0
          ? {
              alsoRequire: ids.slice(1).map((other) => ({ accountId: other, version: states.get(other)!.version })),
              guard: plan.guard,
            }
          : { onlyIfPreviousChanged: true }),
      });
    });
    const results = await db.batch([...cas, ...plan.followUps]);
    if (results[0]!.meta.changes === 1) {
      ledgerStats.writes++;
      return true;
    }
  }
  throw new ConcurrencyError(`accounts ${ids.join(', ')}: gave up after ${MAX_ATTEMPTS} attempts`);
}
