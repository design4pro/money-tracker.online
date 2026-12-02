import { and, eq, gte, isNull, lt, notInArray } from 'drizzle-orm';

import { schema } from '@mt/db';

import type { Db } from './db';

/**
 * The transactions that count in statistics and budgets for a time range (start inclusive, end exclusive): real,
 * non-transfer money movement. Planned and trashed rows, rows marked "exclude from stats" and rows of accounts
 * marked "exclude from stats" are left out. Amounts are in the base currency.
 */
export function countedTransactions(db: Db, userId: string, start: Date, end: Date) {
  const t = schema.transactions;
  return db
    .select({ time: t.time, categoryId: t.categoryId, type: t.type, refAmount: t.refAmount })
    .from(t)
    .where(
      and(
        eq(t.userId, userId),
        isNull(t.deletedAt),
        isNull(t.transferId),
        eq(t.isPlanned, false),
        eq(t.excludeFromStats, false),
        notInArray(
          t.accountId,
          db
            .select({ id: schema.accounts.id })
            .from(schema.accounts)
            .where(and(eq(schema.accounts.userId, userId), eq(schema.accounts.excludeFromStats, true))),
        ),
        gte(t.time, start),
        lt(t.time, end),
      ),
    );
}
