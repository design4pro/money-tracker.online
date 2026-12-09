/**
 * One statement that deletes the user's transaction groups holding fewer than 2 items (their items cascade). It is
 * appended to the batch of every permanent delete, so a group never outlives the member that made it a group.
 * A trashed member still counts: only a permanent delete removes the item.
 */
export const dissolveUndersizedGroups = (db: D1Database, userId: string): D1PreparedStatement =>
  db
    .prepare(
      `DELETE FROM transaction_groups
       WHERE user_id = ?
         AND (SELECT COUNT(*) FROM transaction_group_items WHERE group_id = transaction_groups.id) < 2`,
    )
    .bind(userId);
