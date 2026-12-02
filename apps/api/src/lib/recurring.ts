import { and, eq, isNotNull, lte } from 'drizzle-orm';

import { schema } from '@mt/db';
import { createTransaction } from '@mt/ledger';
import { nextOccurrenceAfter } from '@mt/shared';

import type { Bindings } from '../env';
import { getDb } from './db';
import { accountCurrency, computeRefAmount } from './ref-amount';

/** One run catches up at most this many missed occurrences of a rule; the next run continues. */
export const MAX_CATCH_UP = 60;

type Rule = typeof schema.recurringPayments.$inferSelect;

/** The occurrence after `date`, as stored in `nextDate` (null once the rule is past its end date). */
export function advance(rule: Rule, date: string): string | null {
  return nextOccurrenceAfter(rule, date, rule.endDate);
}

const isDuplicate = (error: unknown) => String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE');

/**
 * Records the rule's next occurrences as transactions, oldest first, and moves `nextDate` past each one.
 * Stops at `limit` occurrences, at `through` (a day, inclusive) or when the rule ends. Must run inside the user's
 * ledger writer. An occurrence that is already recorded (a run that died after the insert) is not recorded twice:
 * the unique index on the transaction rejects it and the rule just moves on. Returns how many were recorded.
 */
export async function recordOccurrences(
  env: Bindings,
  userId: string,
  ruleId: string,
  opts: { limit: number; through?: string },
): Promise<number> {
  const db = getDb(env.DB);
  let recorded = 0;
  while (recorded < opts.limit) {
    const [rule] = await db
      .select()
      .from(schema.recurringPayments)
      .where(and(eq(schema.recurringPayments.id, ruleId), eq(schema.recurringPayments.userId, userId)));
    const date = rule?.nextDate;
    if (!rule || !date || (opts.through && date > opts.through)) break;

    const time = new Date(`${date}T12:00:00.000Z`);
    const refAmount = await computeRefAmount(db, {
      userId,
      currencyCode: await accountCurrency(db, userId, rule.accountId),
      amount: rule.amount,
      time,
    });
    try {
      await createTransaction(env.DB, {
        userId,
        accountId: rule.accountId,
        categoryId: rule.categoryId,
        type: rule.type,
        amount: rule.amount,
        refAmount,
        time,
        note: rule.note ?? rule.name,
        recurringId: rule.id,
        occurrenceDate: date,
      });
      recorded += 1;
    } catch (error) {
      if (!isDuplicate(error)) throw error;
    }
    await db
      .update(schema.recurringPayments)
      .set({ nextDate: advance(rule, date) })
      .where(eq(schema.recurringPayments.id, rule.id));
  }
  return recorded;
}

/** Cron entry point: asks each user's ledger writer to record what its auto-record rules owe up to `today`. */
export async function recordDueRecurring(env: Bindings, today: string): Promise<number> {
  const t = schema.recurringPayments;
  const due = await getDb(env.DB)
    .select({ id: t.id, userId: t.userId })
    .from(t)
    .where(and(eq(t.status, 'active'), eq(t.autoRecord, true), isNotNull(t.nextDate), lte(t.nextDate, today)));
  let recorded = 0;
  for (const rule of due) {
    try {
      recorded += await env.LEDGER.getByName(rule.userId).recordRecurring(rule.id, {
        limit: MAX_CATCH_UP,
        through: today,
      });
    } catch (error) {
      // One broken rule (for example a deleted-account edge) must not stop the others; it is retried tomorrow.
      console.error(`recurring payment ${rule.id} failed`, error);
    }
  }
  return recorded;
}
