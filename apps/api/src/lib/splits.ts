import { and, asc, eq, inArray } from 'drizzle-orm';

import { schema } from '@mt/db';

import type { Db } from './db';

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const CHUNK = 100;

export interface SplitDto {
  id: string;
  categoryId: string | null;
  amount: string;
  note: string | null;
}

/** The splits of the given transactions in display order, looked up in chunks within D1's bound-parameter limit. */
export async function splitsByTransaction(db: Db, transactionIds: string[]): Promise<Map<string, SplitDto[]>> {
  const s = schema.transactionSplits;
  const result = new Map<string, SplitDto[]>();
  for (let i = 0; i < transactionIds.length; i += CHUNK) {
    const rows = await db
      .select({ id: s.id, transactionId: s.transactionId, categoryId: s.categoryId, amount: s.amount, note: s.note })
      .from(s)
      .where(inArray(s.transactionId, transactionIds.slice(i, i + CHUNK)))
      .orderBy(asc(s.position));
    for (const { transactionId, ...split } of rows) {
      result.set(transactionId, [...(result.get(transactionId) ?? []), split]);
    }
  }
  return result;
}

export async function hasSplits(db: Db, userId: string, transactionId: string): Promise<boolean> {
  const rows = await db
    .select({ id: schema.transactionSplits.id })
    .from(schema.transactionSplits)
    .where(and(eq(schema.transactionSplits.userId, userId), eq(schema.transactionSplits.transactionId, transactionId)))
    .limit(1);
  return rows.length > 0;
}
