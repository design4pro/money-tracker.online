import { and, count, eq, gt, inArray, isNotNull, isNull, lte, type SQL } from 'drizzle-orm';

import { schema } from '@mt/db';
import { ConcurrencyError, ConflictError, createTransaction, NotFoundError, ValidationError } from '@mt/ledger';
import { nextOccurrenceAfter } from '@mt/shared';

import type { Bindings } from '../env';
import { getDb, type Db } from './db';
import { assertOwnCategory } from './ownership';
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

/** The rule after the skip; an ended rule has nothing left to skip. */
export type SkipRecurringResult = { ok: true; rule: Rule } | { ok: false; error: 'nothing_to_record' };

/** Moves the rule past its next occurrence without recording it. Must run inside the user's ledger writer. */
export async function skipOccurrence(env: Bindings, userId: string, ruleId: string): Promise<SkipRecurringResult> {
  const db = getDb(env.DB);
  const t = schema.recurringPayments;
  const [rule] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, ruleId), eq(t.userId, userId)));
  if (!rule) throw new NotFoundError(`recurring payment ${ruleId}`);
  if (!rule.nextDate) return { ok: false, error: 'nothing_to_record' };
  // Guarded by the date that was read, so a writer that bypasses the ledger writer is not skipped over.
  const [row] = await db
    .update(t)
    .set({ nextDate: advance(rule, rule.nextDate) })
    .where(and(eq(t.id, rule.id), eq(t.nextDate, rule.nextDate)))
    .returning();
  if (!row) throw new ConcurrencyError(`recurring payment ${ruleId} moved while being skipped`);
  return { ok: true, rule: row };
}

/** The statement that clears the occurrence marks of the user's transactions matching `which`, trashed ones included. */
function clearMarks(db: Db, userId: string, which: SQL) {
  const t = schema.transactions;
  return db
    .update(t)
    .set({ recurringId: null, occurrenceDate: null, updatedAt: new Date() })
    .where(and(which, eq(t.userId, userId)));
}

/** The fields of a rule that can be edited; only the given ones change. */
export type RulePatch = Partial<
  Pick<Rule, 'name' | 'categoryId' | 'amount' | 'note' | 'endDate' | 'autoRecord' | 'status'>
>;

/**
 * Edits a rule and returns it. An end date that would leave paid occurrences after it is refused; one that is accepted
 * ends the rule when the next occurrence falls after it. Must run inside the user's ledger writer.
 */
export async function updateRule(env: Bindings, userId: string, ruleId: string, patch: RulePatch): Promise<Rule> {
  const db = getDb(env.DB);
  const t = schema.transactions;
  const r = schema.recurringPayments;
  const [rule] = await db
    .select()
    .from(r)
    .where(and(eq(r.id, ruleId), eq(r.userId, userId)));
  if (!rule) throw new NotFoundError(`recurring payment ${ruleId}`);
  await assertOwnCategory(db, userId, patch.categoryId);
  if (patch.endDate && patch.endDate < rule.startDate) {
    throw new ValidationError('endDate must not be before startDate');
  }
  // The rule's transactions whose occurrence falls after the new end date, if one is sent.
  const afterEndDate = patch.endDate ? and(eq(t.recurringId, ruleId), gt(t.occurrenceDate, patch.endDate)) : undefined;
  if (afterEndDate) {
    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(t)
      .where(and(afterEndDate, eq(t.userId, userId), isNull(t.deletedAt)));
    if (total > 0) {
      throw new ConflictError(
        total === 1
          ? '1 occurrence after this date has a payment; unmatch it first'
          : `${total} occurrences after this date have payments; unmatch them first`,
      );
    }
  }
  // A new end date can end the rule early; it never revives a rule that already ended.
  const ends = Boolean(patch.endDate && rule.nextDate && rule.nextDate > patch.endDate);
  const ruleUpdate = db
    .update(r)
    .set({ ...patch, ...(ends && { nextDate: null }) })
    .where(eq(r.id, rule.id))
    .returning();
  if (!afterEndDate) return (await ruleUpdate)[0]!;
  // Only trashed transactions are left after the end date: they lose their marks, so restoring one cannot bring back a
  // payment outside the schedule.
  const [, rows] = await db.batch([clearMarks(db, userId, afterEndDate), ruleUpdate]);
  return rows[0]!;
}

/**
 * Deletes a rule and keeps its transactions: one batch clears the occurrence marks on all of them, trashed ones
 * included, and removes the rule. Amounts and balances stay as they are. Must run inside the user's ledger writer.
 */
export async function deleteRule(env: Bindings, userId: string, ruleId: string): Promise<void> {
  const db = getDb(env.DB);
  const r = schema.recurringPayments;
  const [, deleted] = await db.batch([
    clearMarks(db, userId, eq(schema.transactions.recurringId, ruleId)),
    db
      .delete(r)
      .where(and(eq(r.id, ruleId), eq(r.userId, userId)))
      .returning({ id: r.id }),
  ]);
  if (deleted.length === 0) throw new NotFoundError(`recurring payment ${ruleId}`);
}

/**
 * Deletes an account; its rules go with it (cascade), so the same batch first clears the marks of their payments,
 * which may sit on other accounts. Must run inside the user's ledger writer.
 */
export async function deleteAccountAndRules(env: Bindings, userId: string, accountId: string): Promise<void> {
  const db = getDb(env.DB);
  const a = schema.accounts;
  const r = schema.recurringPayments;
  const rulesOfAccount = db
    .select({ id: r.id })
    .from(r)
    .where(and(eq(r.accountId, accountId), eq(r.userId, userId)));
  await db.batch([
    clearMarks(db, userId, inArray(schema.transactions.recurringId, rulesOfAccount)),
    db.delete(a).where(and(eq(a.id, accountId), eq(a.userId, userId))),
  ]);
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
