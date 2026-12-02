import { usersWithExpiredTrash } from '@mt/ledger';

import type { Bindings } from '../env';

/** Rows stay in the trash this long before the daily sweep removes them for good (same as upstream). */
export const TRASH_RETENTION_DAYS = 30;

/** Cron entry point: asks each user's ledger writer to purge its expired trash. Returns the rows removed. */
export async function purgeExpiredTrash(env: Bindings, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  let removed = 0;
  for (const userId of await usersWithExpiredTrash(env.DB, cutoff)) {
    removed += await env.LEDGER.getByName(userId).purgeTrash(cutoff.getTime());
  }
  return removed;
}
