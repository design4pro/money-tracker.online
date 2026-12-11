import Big from 'big.js';
import { and, count, eq, gt, inArray, isNotNull, isNull, lte, type SQL } from 'drizzle-orm';

import { schema } from '@mt/db';
import {
  ConcurrencyError,
  ConflictError,
  createTransaction,
  dissolveUndersizedGroups,
  NotFoundError,
  ValidationError,
} from '@mt/ledger';
import { isOccurrence, newestOccurrenceDay, nextOccurrenceAfter, INSTALLMENT_NEEDS_END_DATE } from '@mt/shared';

import type { Bindings } from '../env';
import { pauseNaming } from './automations';
import { getDb, type Db } from './db';
import { occurrenceAmounts } from './occurrence-amount';
import { paymentsOf } from './occurrences';
import { assertOwnCategory } from './ownership';
import { computeRefAmount } from './ref-amount';

/** One run catches up at most this many missed occurrences of a rule; the next run continues. */
export const MAX_CATCH_UP = 60;

type Rule = typeof schema.recurringPayments.$inferSelect;

/** The occurrence after `date`, as stored in `nextDate` (null once the rule is past its end date). */
export function advance(rule: Rule, date: string): string | null {
  return nextOccurrenceAfter(rule, date, rule.endDate);
}

const isDuplicate = (error: unknown) => String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE');

/** A currency code sent by a client must be in the currencies table. */
export async function assertKnownCurrency(db: Db, code: string | null | undefined): Promise<void> {
  if (!code) return;
  const c = schema.currencies;
  const [row] = await db.select({ code: c.code }).from(c).where(eq(c.code, code));
  if (!row) throw new ValidationError(`unknown currency ${code}`);
}

/** Refuses an amount with more decimal places than the currency has, so what is booked is what was entered. */
function assertFitsCurrency(amount: string, { code, decimals }: { code: string; decimals: number }): void {
  if (!new Big(amount).round(decimals).eq(amount)) {
    throw new ValidationError(`amount has more decimal places than ${code} allows (${decimals})`);
  }
}

/** An occurrence of a rule in another currency cannot be priced in its account's: no rate is stored for its day. */
class NoOccurrenceRateError extends ValidationError {
  constructor(
    readonly currencyCode: string,
    day: string,
  ) {
    super(`No exchange rate for ${currencyCode} on ${day}; enter the amount to record`);
  }
}

/** Whether a transaction, in the trash or not, already carries the mark of the occurrence on `day`. */
async function isRecorded(db: Db, rule: Rule, day: string): Promise<boolean> {
  const t = schema.transactions;
  const [row] = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.recurringId, rule.id), eq(t.occurrenceDate, day), eq(t.userId, rule.userId)));
  return row !== undefined;
}

/**
 * The transaction an occurrence asks for: on `day` at 12:00 UTC, with the rule's account, category, amount and note
 * (its name without one), priced at that day's rate and marked as the occurrence's payment. The amount of a rule in
 * another currency is converted into the account's at that day's rate. An entered `amount`, in the account's currency,
 * takes the place of the rule's.
 */
async function createOccurrenceTransaction(
  env: Bindings,
  rule: Rule,
  day: string,
  { amount: entered, ...pricing }: { amount?: string } & Parameters<typeof computeRefAmount>[2] = {},
): Promise<void> {
  const db = getDb(env.DB);
  const { userId, accountId } = rule;
  const time = new Date(`${day}T12:00:00.000Z`);
  const { account, expectedOn } = await occurrenceAmounts(db, userId, rule);
  if (entered) assertFitsCurrency(entered, account);
  const amount = entered ?? (await expectedOn(day));
  // Only a conversion can come up empty, so the rule has a currency of its own.
  if (amount === null) throw new NoOccurrenceRateError(rule.currencyCode!, day);
  const currencyCode = account.code;
  const refAmount = await computeRefAmount(db, { userId, currencyCode, amount, time }, pricing);
  await createTransaction(env.DB, {
    userId,
    accountId,
    categoryId: rule.categoryId,
    type: rule.type,
    amount,
    refAmount,
    time,
    note: rule.note ?? rule.name,
    recurringId: rule.id,
    occurrenceDate: day,
  });
}

/**
 * The rule and the payment of its occurrence on `day`, for an action on that occurrence. A day that is not an
 * occurrence of the rule is not found; one after the next occurrence is refused.
 */
async function findOccurrence(db: Db, userId: string, ruleId: string, day: string) {
  const t = schema.recurringPayments;
  const [rule] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, ruleId), eq(t.userId, userId)));
  if (!rule) throw new NotFoundError(`recurring payment ${ruleId}`);
  if (!isOccurrence(rule, day, rule.endDate)) throw new NotFoundError(`occurrence ${day}`);
  if (day > newestOccurrenceDay(rule, new Date().toISOString().slice(0, 10))) {
    throw new ConflictError('this occurrence is after the next one');
  }
  const payments = await paymentsOf(db, userId, rule, [day]);
  return { rule, payment: payments.get(day) ?? null };
}

/**
 * Records the occurrence of a rule on `day`: the next one, which moves the rule on, or an earlier one that is not paid,
 * which does not. It is recorded at `amount` if one is given. One that is already paid is refused; if it is still the
 * next one (a run that died after the insert), the rule moves on first. Answers the rule. Must run inside the user's
 * ledger writer.
 */
export async function recordOccurrence(
  env: Bindings,
  userId: string,
  ruleId: string,
  day: string,
  amount?: string,
): Promise<Rule> {
  const db = getDb(env.DB);
  const { rule, payment } = await findOccurrence(db, userId, ruleId, day);
  if (payment) {
    await moveCursorPast(db, rule, day);
    throw new ConflictError('this occurrence already has a payment; unmatch it first');
  }
  await createOccurrenceTransaction(env, rule, day, { amount, acceptsRefAmount: false });
  return moveCursorPast(db, rule, day);
}

/**
 * The rule after its occurrence on `day` got a payment: moved on if that was the next one, otherwise as it was. The
 * move is guarded by the day that was read, so a writer that bypasses the ledger writer is not overwritten; the payment
 * stands either way, so the rule is then answered as it stands.
 */
async function moveCursorPast(db: Db, rule: Rule, day: string): Promise<Rule> {
  if (day !== rule.nextDate) return rule;
  const t = schema.recurringPayments;
  const [moved] = await db
    .update(t)
    .set({ nextDate: advance(rule, day) })
    .where(and(eq(t.id, rule.id), eq(t.nextDate, day)))
    .returning();
  if (moved) return moved;
  const [current] = await db.select().from(t).where(eq(t.id, rule.id));
  return current!;
}

/**
 * Makes an existing transaction the payment of the occurrence on `day`: the next one, which moves the rule on, or an
 * earlier one that is not paid, which does not. The transaction gets the occurrence's mark and is otherwise unchanged,
 * so no balance moves. A trashed transaction that holds the mark gives it up in the same batch. Answers the rule. Must
 * run inside the user's ledger writer.
 */
export async function matchOccurrence(
  env: Bindings,
  userId: string,
  ruleId: string,
  day: string,
  transactionId: string,
): Promise<Rule> {
  const db = getDb(env.DB);
  const { rule, payment } = await findOccurrence(db, userId, ruleId, day);
  const t = schema.transactions;
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, transactionId), eq(t.userId, userId)));
  if (!row) throw new NotFoundError(`transaction ${transactionId}`);
  if (row.deletedAt) throw new ValidationError('a transaction in the trash cannot be matched; restore it first');
  if (row.isPlanned) throw new ValidationError('a planned transaction cannot be matched');
  if (row.type !== rule.type) throw new ValidationError(`only an ${rule.type} can pay this recurring payment`);
  if (payment) throw new ConflictError('this occurrence already has a payment; unmatch it first');
  if (row.recurringId) throw new ConflictError('this transaction already pays an occurrence; unmatch it first');

  // The occurrence has no payment, so only a trashed transaction can still hold its mark.
  const heldInTrash = and(eq(t.recurringId, rule.id), eq(t.occurrenceDate, day), isNotNull(t.deletedAt));
  // Guarded by what was checked, so a writer that bypasses the ledger writer is not overwritten.
  const asRead = and(
    eq(t.id, row.id),
    eq(t.userId, userId),
    eq(t.type, rule.type),
    eq(t.isPlanned, false),
    isNull(t.recurringId),
    isNull(t.deletedAt),
  );
  const [, marked] = await db.batch([
    clearMarks(db, userId, heldInTrash!),
    db
      .update(t)
      .set({ recurringId: rule.id, occurrenceDate: day, updatedAt: new Date() })
      .where(asRead)
      .returning({ id: t.id }),
  ]);
  if (marked.length === 0) throw new ConcurrencyError(`transaction ${row.id} changed while being matched`);
  return moveCursorPast(db, rule, day);
}

/**
 * Stops the payment of the occurrence on `day` from paying it. The transaction is otherwise unchanged and the rule's
 * next occurrence stays where it is. Answers the rule. Must run inside the user's ledger writer.
 */
export async function unmatchOccurrence(env: Bindings, userId: string, ruleId: string, day: string): Promise<Rule> {
  const db = getDb(env.DB);
  const { rule, payment } = await findOccurrence(db, userId, ruleId, day);
  if (!payment) throw new ConflictError('this occurrence has no payment');
  const t = schema.transactions;
  // Guarded by the mark that was read, so a writer that bypasses the ledger writer is not overwritten.
  const asRead = and(
    eq(t.id, payment.transactionId),
    eq(t.recurringId, rule.id),
    eq(t.occurrenceDate, day),
    isNull(t.deletedAt),
  );
  const [cleared] = await clearMarks(db, userId, asRead!).returning({ id: t.id });
  if (!cleared) throw new ConcurrencyError(`transaction ${payment.transactionId} changed while being unmatched`);
  return rule;
}

/**
 * Records the rule's next occurrences as transactions, oldest first, and moves `nextDate` past each one.
 * Stops at `limit` occurrences, at `through` (a day, inclusive) or when the rule ends. Must run inside the user's
 * ledger writer. An occurrence that is already recorded (a run that died after the insert) is not recorded twice:
 * the unique index on the transaction rejects it and the rule just moves on. A given `amount` replaces the rule's on
 * what is recorded; it was entered for that one occurrence, so if that is already recorded the run ends there. With
 * `auto` it stops unless the rule, as it stands now, is one to record automatically, and at an occurrence that has no
 * exchange rate yet, which a later run records; without `auto` that occurrence is refused. Returns how many were
 * recorded.
 */
export async function recordOccurrences(
  env: Bindings,
  userId: string,
  ruleId: string,
  opts: { limit: number; through?: string; amount?: string; auto?: boolean },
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
    if (opts.auto && (!rule.autoRecord || rule.variableAmount || rule.status !== 'active')) break;

    let alreadyRecorded = false;
    try {
      await createOccurrenceTransaction(env, rule, date, { amount: opts.amount, acceptsRefAmount: false });
      recorded += 1;
    } catch (error) {
      if (error instanceof NoOccurrenceRateError && !(await isRecorded(db, rule, date))) {
        if (!opts.auto) throw error;
        console.warn(`recurring ${rule.id}: no rate for ${error.currencyCode} on ${date}`);
        break;
      }
      if (!(error instanceof NoOccurrenceRateError) && !isDuplicate(error)) throw error;
      alreadyRecorded = true;
    }
    await db
      .update(schema.recurringPayments)
      .set({ nextDate: advance(rule, date) })
      .where(eq(schema.recurringPayments.id, rule.id));
    if (alreadyRecorded && opts.amount) break;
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

/**
 * The statement that clears the occurrence marks of the user's transactions matching `which`; trashed ones match too
 * unless `which` leaves them out.
 */
function clearMarks(db: Db, userId: string, which: SQL) {
  const t = schema.transactions;
  return db
    .update(t)
    .set({ recurringId: null, occurrenceDate: null, updatedAt: new Date() })
    .where(and(which, eq(t.userId, userId)));
}

/** The fields of a rule that can be edited; only the given ones change. */
export type RulePatch = Partial<
  Pick<
    Rule,
    | 'name'
    | 'kind'
    | 'categoryId'
    | 'amount'
    | 'currencyCode'
    | 'variableAmount'
    | 'note'
    | 'endDate'
    | 'autoRecord'
    | 'status'
  >
>;

/**
 * The next occurrence an ended rule gets when its end date moves later, to `endDate`: the first one from today (UTC)
 * that is after the old end date and that no transaction pays, or null if that is after `endDate`. Days up to the old
 * end date were already recorded, matched or skipped, including any still ahead of today.
 */
async function restartDate(db: Db, rule: Rule, endDate: string | null): Promise<string | null> {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const passed = rule.endDate && rule.endDate > yesterday ? rule.endDate : yesterday;
  const t = schema.transactions;
  const payments = await db
    .select({ day: t.occurrenceDate })
    .from(t)
    .where(
      and(eq(t.recurringId, rule.id), eq(t.userId, rule.userId), gt(t.occurrenceDate, passed), isNull(t.deletedAt)),
    );
  const paid = new Set(payments.map((payment) => payment.day));
  let day = nextOccurrenceAfter(rule, passed, endDate);
  while (day && paid.has(day)) day = nextOccurrenceAfter(rule, day, endDate);
  return day;
}

/**
 * Refuses a patch that would leave an installment without an end date. A patch that touches neither the kind nor the
 * end date passes.
 */
function assertInstallmentEnds(rule: Rule, patch: RulePatch): void {
  if (patch.kind === undefined && patch.endDate === undefined) return;
  const { kind, endDate } = { ...rule, ...patch };
  if (kind === 'installment' && !endDate) throw new ValidationError(INSTALLMENT_NEEDS_END_DATE);
}

/** Why a rule cannot have a variable amount, and the field to name in the refusal; null when nothing is wrong. */
export function variableAmountConflict(
  rule: Pick<Rule, 'variableAmount' | 'kind' | 'autoRecord'>,
): { field: keyof RulePatch; message: string } | null {
  if (!rule.variableAmount) return null;
  if (rule.kind === 'subscription') {
    return {
      field: 'variableAmount',
      message: 'a subscription has a fixed price: turn off variableAmount or change kind',
    };
  }
  if (rule.autoRecord) {
    return {
      field: 'autoRecord',
      message: 'a variable amount cannot be recorded automatically: turn off autoRecord or variableAmount',
    };
  }
  return null;
}

/**
 * Refuses a patch that would leave a variable amount on a rule that cannot have one. A patch that touches none of the
 * three fields passes.
 */
function assertVariableAmountAllowed(rule: Rule, patch: RulePatch): void {
  if (patch.variableAmount === undefined && patch.kind === undefined && patch.autoRecord === undefined) return;
  const conflict = variableAmountConflict({ ...rule, ...patch });
  if (conflict) throw new ValidationError(conflict.message);
}

/**
 * Edits a rule and returns it. Moving the end date before a paid occurrence is refused; an accepted end date ends the
 * rule when the next occurrence falls after it. Moving an ended rule's end date later, or clearing it, gives it a next
 * occurrence again (see `restartDate`) and records nothing. Must run inside the user's ledger writer.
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
  await assertKnownCurrency(db, patch.currencyCode);
  if (patch.endDate && patch.endDate < rule.startDate) {
    throw new ValidationError('endDate must not be before startDate');
  }
  assertInstallmentEnds(rule, patch);
  assertVariableAmountAllowed(rule, patch);
  // The rule's transactions whose occurrence falls after the end date, if the patch moves it to another day.
  const afterEndDate =
    patch.endDate && patch.endDate !== rule.endDate
      ? and(eq(t.recurringId, ruleId), gt(t.occurrenceDate, patch.endDate))
      : undefined;
  if (afterEndDate) {
    // Only an occurrence within the current end date can be unmatched, so only its payment can stand in the way.
    const unmatchable = rule.endDate ? lte(t.occurrenceDate, rule.endDate) : undefined;
    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(t)
      .where(and(afterEndDate, unmatchable, eq(t.userId, userId), isNull(t.deletedAt)));
    if (total > 0) {
      throw new ConflictError(
        total === 1
          ? '1 occurrence after this date has a payment; unmatch it first'
          : `${total} occurrences after this date have payments; unmatch them first`,
      );
    }
  }
  // A new end date can end the rule early, or restart an ended one.
  const ends = Boolean(patch.endDate && rule.nextDate && rule.nextDate > patch.endDate);
  const movesLater =
    rule.endDate !== null && patch.endDate !== undefined && (patch.endDate === null || patch.endDate > rule.endDate);
  const restart = !rule.nextDate && movesLater ? await restartDate(db, rule, patch.endDate ?? null) : null;
  const ruleUpdate = db
    .update(r)
    .set({ ...patch, ...(ends && { nextDate: null }), ...(restart && { nextDate: restart }) })
    .where(eq(r.id, rule.id))
    .returning();
  if (!afterEndDate) return (await ruleUpdate)[0]!;
  // Trashed transactions after the end date lose their marks, so restoring one cannot bring back a payment outside the
  // schedule. A live one there was outside it before this edit and keeps its mark.
  const trashed = and(afterEndDate, isNotNull(t.deletedAt));
  const [, rows] = await db.batch([clearMarks(db, userId, trashed!), ruleUpdate]);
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
 * which may sit on other accounts, and the account and amount of its templates. Groups left undersized are dissolved after it, as after every permanent delete. Must run inside the user's ledger writer.
 */
export async function deleteAccountAndRules(env: Bindings, userId: string, accountId: string): Promise<void> {
  const db = getDb(env.DB);
  const a = schema.accounts;
  const r = schema.recurringPayments;
  const rulesOfAccount = db
    .select({ id: r.id })
    .from(r)
    .where(and(eq(r.accountId, accountId), eq(r.userId, userId)));
  const [account] = await db
    .select({ name: a.name })
    .from(a)
    .where(and(eq(a.id, accountId), eq(a.userId, userId)));
  const prepare = (query: { toSQL(): { sql: string; params: unknown[] } }) => {
    const { sql, params } = query.toSQL();
    return env.DB.prepare(sql).bind(...params);
  };
  await env.DB.batch([
    // Automations that name the account are paused; a delete of an account that is already gone pauses nothing.
    ...(account ? [pauseNaming(env.DB, userId, { refType: 'account', refId: accountId, label: account.name })] : []),
    prepare(clearMarks(db, userId, inArray(schema.transactions.recurringId, rulesOfAccount))),
    // An amount belongs to its account's currency, so it goes with the account.
    prepare(
      db
        .update(schema.transactionTemplates)
        .set({ accountId: null, amount: null })
        .where(
          and(eq(schema.transactionTemplates.accountId, accountId), eq(schema.transactionTemplates.userId, userId)),
        ),
    ),
    prepare(db.delete(a).where(and(eq(a.id, accountId), eq(a.userId, userId)))),
  ]);
  await dissolveUndersizedGroups(env.DB, userId).run();
}

/** Cron entry point: asks each user's ledger writer to record what its auto-record rules owe up to `today`. */
export async function recordDueRecurring(env: Bindings, today: string): Promise<number> {
  const t = schema.recurringPayments;
  const due = await getDb(env.DB)
    .select({ id: t.id, userId: t.userId, variableAmount: t.variableAmount })
    .from(t)
    .where(and(eq(t.status, 'active'), eq(t.autoRecord, true), isNotNull(t.nextDate), lte(t.nextDate, today)));
  let recorded = 0;
  for (const rule of due) {
    // The API refuses this pair; a row written around it must not have its estimate booked as the real amount.
    if (rule.variableAmount) {
      console.warn(`recurring payment ${rule.id} skipped: a variable amount cannot be auto-recorded`);
      continue;
    }
    try {
      recorded += await env.LEDGER.getByName(rule.userId).recordRecurring(rule.id, {
        limit: MAX_CATCH_UP,
        through: today,
        auto: true,
      });
    } catch (error) {
      // One broken rule (for example a deleted-account edge) must not stop the others; it is retried tomorrow.
      console.error(`recurring payment ${rule.id} failed`, error);
    }
  }
  return recorded;
}
