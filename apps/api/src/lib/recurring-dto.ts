import { and, count, eq, inArray, isNull } from 'drizzle-orm';

import { schema } from '@mt/db';
import { occurrenceCount, type RecurringPaymentDto } from '@mt/shared';

import type { Db } from './db';
import { refConverter } from './ref-amount';

type Row = typeof schema.recurringPayments.$inferSelect;

/**
 * How many transactions not in the trash carry each rule's id; a rule with none has no entry. The user's rules are
 * picked by a subquery, so the number of bound parameters does not grow with the number of rules.
 */
async function paymentCounts(db: Db, userId: string): Promise<Map<string | null, number>> {
  const t = schema.transactions;
  const r = schema.recurringPayments;
  const rows = await db
    .select({ recurringId: t.recurringId, total: count() })
    .from(t)
    .where(
      and(
        inArray(t.recurringId, db.select({ id: r.id }).from(r).where(eq(r.userId, userId))),
        eq(t.userId, userId),
        isNull(t.deletedAt),
      ),
    )
    .groupBy(t.recurringId);
  return new Map(rows.map((row) => [row.recurringId, row.total]));
}

const toDto = (
  row: Row,
  currencyCode: string,
  refAmount: string | null,
  paymentCount: number,
): RecurringPaymentDto => ({
  id: row.id,
  name: row.name,
  accountId: row.accountId,
  categoryId: row.categoryId,
  type: row.type,
  kind: row.kind,
  variableAmount: row.variableAmount,
  amount: row.amount,
  currencyCode,
  refAmount,
  note: row.note,
  unit: row.unit,
  interval: row.interval,
  startDate: row.startDate,
  endDate: row.endDate,
  nextDate: row.nextDate,
  autoRecord: row.autoRecord,
  status: row.status,
  paymentCount,
  occurrenceTotal: occurrenceCount(row, row.endDate),
});

/**
 * The rules as DTOs, each with its currency (its own, else the account's), its amount converted from that currency
 * into the base currency at the newest rate stored on or before now, and the number of its payments. One converter
 * serves the whole list, so each currency's rate is looked up once.
 */
export async function toRecurringDtos(
  db: Db,
  userId: string,
  isDemo: boolean,
  rows: Row[],
): Promise<RecurringPaymentDto[]> {
  if (rows.length === 0) return [];
  const a = schema.accounts;
  const [converter, accounts, counts] = await Promise.all([
    refConverter(db, userId, isDemo),
    db.select({ id: a.id, currencyCode: a.currencyCode }).from(a).where(eq(a.userId, userId)),
    paymentCounts(db, userId),
  ]);
  const currencyOf = new Map(accounts.map((account) => [account.id, account.currencyCode]));
  const time = new Date();
  return Promise.all(
    rows.map(async (row) => {
      // A rule goes with its account (cascade), so the account is there to fall back to.
      const currencyCode = row.currencyCode ?? currencyOf.get(row.accountId)!;
      const refAmount = await converter.convert({ currencyCode, amount: row.amount, time });
      return toDto(row, currencyCode, refAmount, counts.get(row.id) ?? 0);
    }),
  );
}
