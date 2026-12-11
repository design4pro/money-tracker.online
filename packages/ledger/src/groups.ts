/** A group holds at most this many transactions. */
export const MAX_GROUP_SIZE = 500;

/**
 * The statements that put the two legs of a new transfer in the same place, for the batch that links them. When one
 * leg is in a group, the other joins it, unless that group is full. When the legs are in different groups, both leave,
 * and a group left too small is deleted. Each change needs the expense to be a leg of `transferId`, so a link that
 * wrote nothing moves nothing.
 */
export function regroupLinkedLegs(
  db: D1Database,
  p: { userId: string; expenseId: string; incomeId: string; transferId: string },
): D1PreparedStatement[] {
  const linked = 'EXISTS (SELECT 1 FROM transactions WHERE id = ?1 AND user_id = ?3 AND transfer_id = ?4)';
  const params = [p.expenseId, p.incomeId, p.userId, p.transferId];
  return [
    db
      .prepare(
        `INSERT INTO transaction_group_items (transaction_id, group_id)
         SELECT CASE i.transaction_id WHEN ?1 THEN ?2 ELSE ?1 END, i.group_id
         FROM transaction_group_items i
         WHERE i.transaction_id IN (?1, ?2)
           AND (SELECT COUNT(*) FROM transaction_group_items WHERE transaction_id IN (?1, ?2)) = 1
           AND (SELECT COUNT(*) FROM transaction_group_items m WHERE m.group_id = i.group_id) < ${MAX_GROUP_SIZE}
           AND ${linked}`,
      )
      .bind(...params),
    db
      .prepare(
        `DELETE FROM transaction_group_items
         WHERE transaction_id IN (?1, ?2)
           AND (SELECT COUNT(DISTINCT group_id) FROM transaction_group_items WHERE transaction_id IN (?1, ?2)) = 2
           AND ${linked}`,
      )
      .bind(...params),
    dissolveUndersizedGroups(db, p.userId),
  ];
}

/**
 * One statement that deletes the user's transaction groups holding fewer than 2 items (their items cascade). It is
 * appended to the batch of every permanent delete and transfer link, so a group never outlives the member that made it
 * a group. A trashed member still counts as an item.
 */
export const dissolveUndersizedGroups = (db: D1Database, userId: string): D1PreparedStatement =>
  db
    .prepare(
      `DELETE FROM transaction_groups
       WHERE user_id = ?
         AND (SELECT COUNT(*) FROM transaction_group_items WHERE group_id = transaction_groups.id) < 2`,
    )
    .bind(userId);
