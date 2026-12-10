import { NotFoundError, ValidationError } from './errors';
import { dissolveUndersizedGroups } from './groups';
import { restoreTransaction, trashTransaction } from './transactions';

export interface BulkResult {
  /** Rows that were changed. */
  processed: number;
  /** Ids that do not exist, belong to someone else, are transfer legs, or were not in the required state. */
  skipped: string[];
}

/** Runs `operation` for each id one after another; ids that cannot be processed are reported, not fatal. */
async function eachSkipping(ids: readonly string[], operation: (id: string) => Promise<void>): Promise<BulkResult> {
  const skipped: string[] = [];
  let processed = 0;
  for (const id of ids) {
    try {
      await operation(id);
      processed++;
    } catch (error) {
      if (!(error instanceof NotFoundError || error instanceof ValidationError)) throw error;
      skipped.push(id);
    }
  }
  return { processed, skipped };
}

export const trashTransactions = (db: D1Database, p: { userId: string; ids: readonly string[] }) =>
  eachSkipping(p.ids, (id) => trashTransaction(db, { userId: p.userId, id }));

export const restoreTransactions = (db: D1Database, p: { userId: string; ids: readonly string[] }) =>
  eachSkipping(p.ids, (id) => restoreTransaction(db, { userId: p.userId, id }));

/**
 * Removes trashed rows for good. Only trashed, non-transfer rows qualify, and they no longer count towards any
 * balance, so no balance moves. It goes through the user's ledger writer because a concurrent restore must not
 * interleave with the delete. A trashed transfer is deleted as a whole through `deleteTrashedTransfer`.
 */
export async function deleteTrashedTransactions(
  db: D1Database,
  p: { userId: string; ids: readonly string[] },
): Promise<BulkResult> {
  if (p.ids.length === 0) return { processed: 0, skipped: [] };
  const marks = p.ids.map(() => '?').join(', ');
  const [{ results }] = (await db.batch<{ id: string }>([
    db
      .prepare(
        `DELETE FROM transactions
         WHERE user_id = ? AND deleted_at IS NOT NULL AND transfer_id IS NULL AND id IN (${marks})
         RETURNING id`,
      )
      .bind(p.userId, ...p.ids),
    dissolveUndersizedGroups(db, p.userId),
  ])) as [D1Result<{ id: string }>, unknown];
  const deleted = new Set(results.map((r) => r.id));
  return { processed: deleted.size, skipped: p.ids.filter((id) => !deleted.has(id)) };
}

/** Deletes the user's rows that have been in the trash since before `olderThan`. Returns how many. */
export async function purgeTrash(db: D1Database, p: { userId: string; olderThan: Date }): Promise<number> {
  const [{ results }] = (await db.batch<{ id: string }>([
    db
      .prepare(
        `DELETE FROM transactions
         WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at < ?
         RETURNING id`,
      )
      .bind(p.userId, p.olderThan.getTime()),
    dissolveUndersizedGroups(db, p.userId),
  ])) as [D1Result<{ id: string }>, unknown];
  return results.length;
}

/** Users that have something old enough in the trash, so a sweep only wakes the writers that have work. */
export async function usersWithExpiredTrash(db: D1Database, olderThan: Date): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT user_id FROM transactions
       WHERE deleted_at IS NOT NULL AND deleted_at < ?`,
    )
    .bind(olderThan.getTime())
    .all<{ user_id: string }>();
  return results.map((r) => r.user_id);
}
