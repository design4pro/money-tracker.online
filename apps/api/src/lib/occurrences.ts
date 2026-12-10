import { and, between, eq, isNull } from 'drizzle-orm';

import { schema } from '@mt/db';
import type { OccurrenceDto } from '@mt/shared';

import type { Db } from './db';
import { occurrenceAmounts } from './occurrence-amount';

type Rule = typeof schema.recurringPayments.$inferSelect;

/**
 * The transactions that pay the occurrences of `rule` on `days` (newest first), by day. One query covers the days'
 * whole range. A transaction in the trash pays nothing.
 */
export async function paymentsOf(db: Db, userId: string, rule: Rule, days: string[]) {
  const newest = days.at(0);
  const oldest = days.at(-1);
  if (!newest || !oldest) return new Map<string | null, NonNullable<OccurrenceDto['payment']>>();
  const t = schema.transactions;
  const payments = await db
    .select({
      day: t.occurrenceDate,
      transactionId: t.id,
      accountId: t.accountId,
      currencyCode: t.currencyCode,
      amount: t.amount,
      time: t.time,
    })
    .from(t)
    .where(
      and(
        eq(t.recurringId, rule.id),
        between(t.occurrenceDate, oldest, newest),
        eq(t.userId, userId),
        isNull(t.deletedAt),
      ),
    );
  return new Map(payments.map(({ day, ...payment }) => [day, { ...payment, time: payment.time.toISOString() }]));
}

/**
 * The occurrences of `rule` on `days` (newest first), each with the transaction that pays it or, without one, what
 * recording it would write.
 */
export async function toOccurrenceDtos(
  db: Db,
  userId: string,
  isDemo: boolean,
  rule: Rule,
  days: string[],
): Promise<OccurrenceDto[]> {
  if (days.length === 0) return [];
  const [paidBy, amounts] = await Promise.all([
    paymentsOf(db, userId, rule, days),
    occurrenceAmounts(db, userId, rule, isDemo),
  ]);

  return Promise.all(
    days.map(async (day): Promise<OccurrenceDto> => {
      const payment = paidBy.get(day) ?? null;
      const amount = payment ? null : await amounts.expectedOn(day);
      return {
        day,
        status: payment ? 'paid' : day === rule.nextDate ? 'next' : 'not_paid',
        payment,
        expected: amount === null ? null : { amount, currencyCode: amounts.account.code },
      };
    }),
  );
}
