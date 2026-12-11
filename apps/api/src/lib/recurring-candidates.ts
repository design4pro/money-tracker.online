import { and, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';

import { schema } from '@mt/db';
import {
  detectRecurringCandidates,
  matchesRecurringName,
  type CandidateRow,
  type RecurringCandidateDto,
} from '@mt/shared';

import type { Db } from './db';

/** Detection reads at most this many transactions, the newest ones, to stay within the Worker's CPU limit. */
export const MAX_CANDIDATE_ROWS = 20_000;

/**
 * The user's suggested recurring payments as of `today` (`YYYY-MM-DD`, UTC), the most confident first: found in the
 * real, non-transfer transactions of the last 12 months that have a note and pay no occurrence.
 */
export async function loadRecurringCandidates(
  db: Db,
  userId: string,
  today: string,
  maxRows = MAX_CANDIDATE_ROWS,
): Promise<RecurringCandidateDto[]> {
  const t = schema.transactions;
  const c = schema.currencies;
  const from = new Date(`${today}T00:00:00.000Z`);
  from.setUTCFullYear(from.getUTCFullYear() - 1);
  const until = new Date(`${today}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + 1);

  const rows = await db
    .select({
      id: t.id,
      time: t.time,
      amount: t.amount,
      currencyCode: t.currencyCode,
      decimals: c.decimals,
      accountId: t.accountId,
      type: t.type,
      note: t.note,
      categoryId: t.categoryId,
    })
    .from(t)
    .innerJoin(c, eq(c.code, t.currencyCode))
    .where(
      and(
        eq(t.userId, userId),
        gte(t.time, from),
        lt(t.time, until),
        eq(t.isPlanned, false),
        isNull(t.deletedAt),
        eq(t.transferNature, 'not_transfer'),
        isNull(t.recurringId),
        sql`trim(${t.note}) <> ''`,
      ),
    )
    .orderBy(desc(t.time), desc(t.id))
    .limit(maxRows);

  const r = schema.recurringPayments;
  const rules = await db
    .select({ name: r.name, accountId: r.accountId, type: r.type })
    .from(r)
    .where(eq(r.userId, userId));

  const s = schema.recurringCandidateResolutions;
  const resolutions = await db.select({ signature: s.signature }).from(s).where(eq(s.userId, userId));
  const resolved = new Set(resolutions.map((row) => row.signature));

  const history: CandidateRow[] = rows.map((row) => ({ ...row, date: row.time.toISOString().slice(0, 10) }));
  return detectRecurringCandidates(history, {
    today,
    currencyDecimals: Object.fromEntries(rows.map((row) => [row.currencyCode, row.decimals])),
    exclude: (candidate) =>
      resolved.has(candidate.signature) || rules.some((rule) => matchesRecurringName(candidate, rule)),
  });
}

/** Stores that the user dismissed the candidate, so it is not suggested again; the first answer stays. */
export function dismissCandidate(db: Db, userId: string, signature: string) {
  return db
    .insert(schema.recurringCandidateResolutions)
    .values({ userId, signature, resolution: 'dismissed' })
    .onConflictDoNothing();
}

/** Stores that the user made a recurring payment of the candidate, also over an earlier dismissal. */
export function acceptCandidate(db: Db, userId: string, signature: string) {
  const s = schema.recurringCandidateResolutions;
  return db
    .insert(s)
    .values({ userId, signature, resolution: 'accepted' })
    .onConflictDoUpdate({ target: [s.userId, s.signature], set: { resolution: 'accepted', resolvedAt: new Date() } });
}
