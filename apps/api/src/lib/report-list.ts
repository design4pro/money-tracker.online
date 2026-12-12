import { and, or, sql, type SQL } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NO_ID, type PivotMeasure, type ReportPart } from '@mt/shared';

import type { Db } from './db';
import { countedTransactions } from './stats';

/** The filters that pick counted rows rather than transactions, and the dates the report reads. */
interface ReportFilters {
  accountId?: string;
  /** Instants; the report reads whole UTC days. */
  from?: string;
  to?: string;
  measure: PivotMeasure;
  payeeId?: string;
  tagId?: string;
}

/** Without a date the list reads everything. */
const ALL_DAYS = { from: '0000-01-01', to: '9999-12-31' };

/** Ids per bound parameter: well under D1's 2 MB limit on a value. */
const IDS_PER_PARAMETER = 20_000;

/**
 * The parts a report sums under `measure` for these filters, and the condition that lists their transactions.
 * Income is every income row; spending is the expense rows and the categorised income netted from them. A linked
 * refund is filed where the report files it: under the category, payee and tags of what it refunds. `base` holds the
 * conditions on the transaction itself, so it narrows both.
 */
export async function listedRows(
  db: Db,
  userId: string,
  filters: ReportFilters,
  categoryIds: readonly (string | null)[] | undefined,
  base: SQL | undefined,
) {
  const { accountId, from, to, measure, payeeId, tagId } = filters;
  const t = schema.transactions;
  const counted = await countedTransactions(
    db,
    userId,
    { from: from?.slice(0, 10) ?? ALL_DAYS.from, to: to?.slice(0, 10) ?? ALL_DAYS.to },
    accountId ? [accountId] : undefined,
    { withTags: tagId !== undefined },
  );
  const matching = counted.filter(
    (row) =>
      (measure === 'income' ? row.type === 'income' : row.type === 'expense' || row.categoryId !== null) &&
      (!categoryIds || categoryIds.includes(row.categoryId)) &&
      (!payeeId || row.payeeId === (payeeId === NO_ID ? null : payeeId)) &&
      (!tagId || (tagId === NO_ID ? row.tagIds.length === 0 : row.tagIds.includes(tagId))),
  );
  // A few JSON parameters rather than one per id, so any number of ids stays under D1's bound-parameter limits.
  const among = (ids: string[]) => {
    const unique = [...new Set(ids)];
    const chunks = Array.from({ length: Math.max(1, Math.ceil(unique.length / IDS_PER_PARAMETER)) }, (_, i) =>
      unique.slice(i * IDS_PER_PARAMETER, (i + 1) * IDS_PER_PARAMETER),
    );
    return and(
      base,
      or(...chunks.map((chunk) => sql`${t.id} IN (SELECT value FROM json_each(${JSON.stringify(chunk)}))`)),
    );
  };
  const listed = await db
    .select({ id: t.id })
    .from(t)
    .where(among(matching.map((row) => row.transactionId)));
  const ids = new Set(listed.map((row) => row.id));
  const parts: (ReportPart & { transactionId: string })[] = matching
    .filter((row) => ids.has(row.transactionId))
    .map(({ transactionId, time, type, categoryId, refAmount }) => ({
      transactionId,
      day: time.toISOString().slice(0, 10),
      type,
      categoryId,
      refAmount,
    }));
  return { where: among([...ids]), parts };
}
