import { and, between, eq, isNull } from 'drizzle-orm';

import { schema } from '@mt/db';
import type { OccurrenceDto } from '@mt/shared';

import type { Db } from './db';

type Rule = typeof schema.recurringPayments.$inferSelect;

/**
 * The occurrences of `rule` on `days` (newest first), each with the transaction that pays it. One query covers the
 * days' whole range. A transaction in the trash pays nothing.
 */
export async function toOccurrenceDtos(db: Db, userId: string, rule: Rule, days: string[]): Promise<OccurrenceDto[]> {
  const newest = days.at(0);
  const oldest = days.at(-1);
  if (!newest || !oldest) return [];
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
  const paidBy = new Map(payments.map(({ day, ...payment }) => [day, payment]));

  return days.map((day) => {
    const payment = paidBy.get(day);
    return {
      day,
      status: payment ? 'paid' : day === rule.nextDate ? 'next' : 'not_paid',
      payment: payment ? { ...payment, time: payment.time.toISOString() } : null,
    };
  });
}
