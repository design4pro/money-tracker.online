import Big from 'big.js';
import { and, or, sql, type SQL } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NO_ID, reportBuckets, type ListSummary, type PivotMeasure, type ReportGranularity } from '@mt/shared';

import { netByCategory } from './category-spending';
import type { Db } from './db';
import { countedTransactions, type CountedRow } from './stats';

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
const ALL_DAYS = { from: '1970-01-01', to: '9999-12-30' };

/** Ids per bound parameter: well under D1's 2 MB limit on a value. */
const IDS_PER_PARAMETER = 20_000;

/**
 * The counted rows a report sums under `measure` for these filters, and the condition that lists their transactions.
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
  const rows = matching.filter((row) => ids.has(row.transactionId));
  return { where: among([...ids]), rows };
}

const sum = (amounts: Iterable<Big.BigSource>) =>
  [...amounts].reduce<Big>((total, amount) => total.plus(amount), new Big(0));

/**
 * The summary of a report's list: its total under `measure` is the report's figure. Spending is netted within each
 * category and `netPeriod`, never below 0, and then added up.
 */
export function reportTotals(
  rows: readonly CountedRow[],
  measure: PivotMeasure,
  netPeriod?: ReportGranularity,
): ListSummary {
  const periods = new Map<string, CountedRow[]>();
  for (const row of rows) {
    const day = row.time.toISOString().slice(0, 10);
    const key = netPeriod ? reportBuckets({ from: day, to: day }, netPeriod)[0]!.key : '';
    const period = periods.get(key);
    if (period) period.push(row);
    else periods.set(key, [row]);
  }
  const total =
    measure === 'income'
      ? sum(rows.map((row) => row.refAmount))
      : sum([...periods.values()].map((period) => sum(netByCategory(period).values())));
  const income = measure === 'income' ? total : new Big(0);
  const expense = measure === 'expense' ? total : new Big(0);
  return {
    count: new Set(rows.map((row) => row.transactionId)).size,
    income: income.toFixed(),
    expense: expense.toFixed(),
    net: income.minus(expense).toFixed(),
    transfers: '0',
  };
}
