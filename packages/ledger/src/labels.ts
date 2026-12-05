import type { CasGuard } from './cas';
import { NotFoundError } from './errors';

/**
 * Statements that replace a transaction's tags as a whole: a DELETE and, for a non-empty list, one INSERT that
 * expands the ids with `json_each` (one bound parameter however many tags there are). Both run only if `guard`
 * holds, so the caller decides when the replacement is allowed, such as "the row was just inserted" or "the CAS
 * of the same batch will fire". Duplicate ids are written once.
 */
export function tagStatements(
  db: D1Database,
  p: { transactionId: string; tagIds: readonly string[]; guard: CasGuard },
): D1PreparedStatement[] {
  const tagIds = [...new Set(p.tagIds)];
  const statements = [
    db
      .prepare(`DELETE FROM transaction_tags WHERE transaction_id = ? AND (${p.guard.sql})`)
      .bind(p.transactionId, ...p.guard.params),
  ];
  if (tagIds.length > 0) {
    statements.push(
      db
        .prepare(
          `INSERT INTO transaction_tags (transaction_id, tag_id)
           SELECT ?, value FROM json_each(?) WHERE ${p.guard.sql}`,
        )
        .bind(p.transactionId, JSON.stringify(tagIds), ...p.guard.params),
    );
  }
  return statements;
}

/** Holds while the transaction row exists; for statements that follow its INSERT in the same batch. */
export function whenTransactionExists(p: { id: string; userId: string }): CasGuard {
  return { sql: 'EXISTS (SELECT 1 FROM transactions WHERE id = ? AND user_id = ?)', params: [p.id, p.userId] };
}

/**
 * Sets the payee and/or replaces the tags of a transaction in one atomic batch. `undefined` leaves a field alone;
 * `payeeId: null` clears the payee and `tagIds: []` clears the tags. No balance moves, so there is no CAS, and
 * transfer legs are accepted: labels do not touch the money. The ids must have been checked as the user's own.
 */
export async function setTransactionLabels(
  db: D1Database,
  p: { userId: string; id: string; payeeId?: string | null; tagIds?: readonly string[] },
): Promise<void> {
  const exists = await db
    .prepare('SELECT 1 AS found FROM transactions WHERE id = ? AND user_id = ?')
    .bind(p.id, p.userId)
    .first();
  if (!exists) throw new NotFoundError(`transaction ${p.id}`);

  const statements: D1PreparedStatement[] = [];
  if (p.payeeId !== undefined) {
    statements.push(
      db
        .prepare(
          `UPDATE transactions SET payee_id = ?, updated_at = unixepoch('subsec') * 1000
           WHERE id = ? AND user_id = ?`,
        )
        .bind(p.payeeId, p.id, p.userId),
    );
  }
  if (p.tagIds !== undefined) {
    statements.push(
      ...tagStatements(db, {
        transactionId: p.id,
        tagIds: p.tagIds,
        guard: whenTransactionExists({ id: p.id, userId: p.userId }),
      }),
    );
  }
  if (statements.length > 0) await db.batch(statements);
}
