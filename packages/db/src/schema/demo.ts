import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Demo starts per address and UTC day, which the daily limits count (ADR-0011). It holds no plain address and no
 * user, so it is not part of a user's data: backups and account deletion leave it alone, and the rows of earlier days
 * are deleted.
 */
export const demoStartCount = sqliteTable(
  'demo_start_count',
  {
    /** `YYYY-MM-DD`, UTC. */
    day: text('day').notNull(),
    /** Keyed hash of the address; the key changes every day. */
    addressHash: text('address_hash').notNull(),
    starts: integer('starts').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.addressHash] })],
);
