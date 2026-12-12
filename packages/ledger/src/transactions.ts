import Big from 'big.js';

import { positiveAmount, signedAmount, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { casBalances, readAccount, whenCasHolds, type CasGuard, withCas, withCasPair } from './cas';
import { NotFoundError, PlannedFlipError, ValidationError } from './errors';
import { tagStatements, whenTransactionExists } from './labels';
import { assertRefundEdit } from './refunds';

export interface CreateTransactionInput {
  userId: string;
  accountId: string;
  type: TransactionType;
  /** Unsigned, in the account's currency. */
  amount: string;
  /** Unsigned, the same amount in the user's base currency. */
  refAmount: string;
  time: Date;
  categoryId?: string | null;
  /** The caller has checked that the payee and the tags belong to the user. */
  payeeId?: string | null;
  tagIds?: readonly string[];
  note?: string | null;
  /** The amount and currency actually paid; both or neither. The caller has checked that the currency exists. */
  originalAmount?: string | null;
  originalCurrencyCode?: string | null;
  isPlanned?: boolean;
  /** Leaves the row out of statistics; it still moves the balance. */
  excludeFromStats?: boolean;
  /** Marks the row as one occurrence of a recurring payment; recording the same occurrence twice fails on a unique index. */
  recurringId?: string;
  occurrenceDate?: string;
}

export interface UpdateTransactionInput {
  userId: string;
  id: string;
  /** Only the given fields change. A different `accountId` moves the transaction; `amount` is then required when the currencies differ. */
  accountId?: string;
  type?: TransactionType;
  amount?: string;
  refAmount?: string;
  time?: Date;
  categoryId?: string | null;
  /** `null` clears the payee. The caller has checked that the payee and the tags belong to the user. */
  payeeId?: string | null;
  /** Replaces the tags as a whole; `[]` clears them. */
  tagIds?: readonly string[];
  note?: string | null;
  /** The amount and currency actually paid change together; `null` for both clears them. */
  originalAmount?: string | null;
  originalCurrencyCode?: string | null;
  isPlanned?: boolean;
  /** Leaves the row out of statistics or brings it back; it never changes a balance. */
  excludeFromStats?: boolean;
  /**
   * Prices a new amount, day or currency in the base currency when `refAmount` is absent. Called once, before the
   * write, so the caller can price inside its own write queue.
   */
  price?: (p: { currencyCode: string; amount: string; time: Date }) => Promise<string>;
}

interface TransactionRow {
  account_id: string;
  type: TransactionType;
  amount: string;
  ref_amount: string;
  is_planned: number;
  exclude_from_stats: number;
  deleted_at: number | null;
  transfer_id: string | null;
  category_id: string | null;
  payee_id: string | null;
  currency_code: string;
  time: number;
  note: string | null;
  recurring_id: string | null;
  original_amount: string | null;
  original_currency_code: string | null;
}

/**
 * Creates a transaction. A real row moves the account balances in the same atomic batch as the insert;
 * a planned row only inserts. Returns the new transaction id.
 *
 * For an occurrence of a recurring payment, a row in the trash that holds the same occurrence gives up its mark in
 * that batch, so restoring it brings back an ordinary transaction. A row that is not in the trash keeps it and the
 * insert fails.
 */
export async function createTransaction(db: D1Database, input: CreateTransactionInput): Promise<string> {
  const amount = positiveAmount(input.amount, 'amount');
  const refAmount = positiveAmount(input.refAmount, 'refAmount');
  const originalAmount = input.originalAmount == null ? null : positiveAmount(input.originalAmount, 'originalAmount');
  const id = crypto.randomUUID().replaceAll('-', '');
  const planned = input.isPlanned ? 1 : 0;

  await withCas(db, {
    accountId: input.accountId,
    userId: input.userId,
    plan: (account) => ({
      before: releaseTrashedOccurrence(db, input, account.version),
      delta: planned ? new Big(0) : signedAmount(input.type, amount),
      refDelta: planned ? new Big(0) : signedAmount(input.type, refAmount),
      // The id is fresh, so the row exists only if this batch's insert ran, which is when the CAS won.
      followUps: [
        db
          .prepare(
            `INSERT INTO transactions
               (id, user_id, account_id, category_id, payee_id, currency_code, amount, ref_amount, type, time, note,
                is_planned, exclude_from_stats, recurring_id, occurrence_date, original_amount, original_currency_code)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`,
          )
          .bind(
            id,
            input.userId,
            input.accountId,
            input.categoryId ?? null,
            input.payeeId ?? null,
            account.currencyCode,
            amount,
            refAmount,
            input.type,
            input.time.getTime(),
            input.note ?? null,
            planned,
            input.excludeFromStats ? 1 : 0,
            input.recurringId ?? null,
            input.occurrenceDate ?? null,
            originalAmount,
            input.originalCurrencyCode ?? null,
          ),
        ...(input.tagIds?.length
          ? tagStatements(db, {
              transactionId: id,
              tagIds: input.tagIds,
              guard: whenTransactionExists({ id, userId: input.userId }),
            })
          : []),
      ],
    }),
  });

  if (!planned) await rebuildBalances(db, { accountId: input.accountId, userId: input.userId });
  return id;
}

/** Clears the occurrence mark that a trashed row holds on the occurrence `input` is about to take, if any. */
function releaseTrashedOccurrence(
  db: D1Database,
  input: CreateTransactionInput,
  expectedVersion: number,
): D1PreparedStatement[] {
  const { userId, accountId, recurringId, occurrenceDate } = input;
  if (!recurringId || !occurrenceDate) return [];
  const holds = whenCasHolds({ accountId, userId, expectedVersion });
  return [
    db
      .prepare(
        `UPDATE transactions SET recurring_id = NULL, occurrence_date = NULL, updated_at = unixepoch('subsec') * 1000
         WHERE user_id = ? AND recurring_id = ? AND occurrence_date = ? AND deleted_at IS NOT NULL AND ${holds.sql}`,
      )
      .bind(userId, recurringId, occurrenceDate, ...holds.params),
  ];
}

async function readTransaction(db: D1Database, id: string, userId: string): Promise<TransactionRow> {
  const row = await db
    .prepare(
      `SELECT account_id, type, amount, ref_amount, is_planned, exclude_from_stats, deleted_at, transfer_id, category_id, payee_id, currency_code, time,
              note, recurring_id, original_amount, original_currency_code
       FROM transactions WHERE id = ? AND user_id = ?`,
    )
    .bind(id, userId)
    .first<TransactionRow>();
  if (!row) throw new NotFoundError(`transaction ${id}`);
  if (row.transfer_id) throw new ValidationError('transfer legs must be changed through their transfer');
  return row;
}

/** Soft delete (trash): withdraws a real row from the balances. Idempotent. */
export async function trashTransaction(db: D1Database, p: { userId: string; id: string }): Promise<void> {
  const tx = await readTransaction(db, p.id, p.userId);
  if (tx.deleted_at !== null) return;
  const moves = tx.is_planned === 0;

  await withCas(db, {
    accountId: tx.account_id,
    userId: p.userId,
    plan: () => ({
      delta: moves ? signedAmount(tx.type, tx.amount).times(-1) : new Big(0),
      refDelta: moves ? signedAmount(tx.type, tx.ref_amount).times(-1) : new Big(0),
      followUps: [
        db
          .prepare(
            `UPDATE transactions SET deleted_at = unixepoch('subsec') * 1000, updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND changes() = 1`,
          )
          .bind(p.id, p.userId),
      ],
    }),
  });
  if (moves) await rebuildBalances(db, { accountId: tx.account_id, userId: p.userId });
}

/** Restores a trashed row: a real row counts again. Idempotent. */
export async function restoreTransaction(db: D1Database, p: { userId: string; id: string }): Promise<void> {
  const tx = await readTransaction(db, p.id, p.userId);
  if (tx.deleted_at === null) return;
  const moves = tx.is_planned === 0;

  await withCas(db, {
    accountId: tx.account_id,
    userId: p.userId,
    plan: () => ({
      delta: moves ? signedAmount(tx.type, tx.amount) : new Big(0),
      refDelta: moves ? signedAmount(tx.type, tx.ref_amount) : new Big(0),
      followUps: [
        db
          .prepare(
            `UPDATE transactions SET deleted_at = NULL, updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL AND changes() = 1`,
          )
          .bind(p.id, p.userId),
      ],
    }),
  });
  if (moves) await rebuildBalances(db, { accountId: tx.account_id, userId: p.userId });
}

/**
 * Edits a transaction. The type of one that pays a recurring payment's occurrence is fixed. The balance moves by the difference between what the row contributed before and what it
 * contributes after: a trashed or planned row contributes nothing, so editing it only rewrites the row.
 * With a different `accountId` the old contribution leaves one account and the new one lands on the other, in one
 * atomic batch.
 */
export async function updateTransaction(db: D1Database, input: UpdateTransactionInput): Promise<void> {
  const old = await readTransaction(db, input.id, input.userId);
  const moving = input.accountId !== undefined && input.accountId !== old.account_id;
  const target = moving ? await readAccount(db, input.accountId!, input.userId) : null;
  // The amount is in the account's currency, so a different currency makes the old number meaningless.
  if (target && target.currencyCode !== old.currency_code && input.amount === undefined) {
    throw new ValidationError('amount is required when the account has a different currency');
  }
  const type = input.type ?? old.type;
  // A rule is paid by transactions of its own type; a trashed one counts too, as restoring it makes it pay again.
  if (type !== old.type && old.recurring_id !== null) {
    throw new ValidationError('unmatch it from its recurring payment first');
  }
  const amount = input.amount === undefined ? old.amount : positiveAmount(input.amount, 'amount');
  let refAmount = old.ref_amount;
  if (input.refAmount !== undefined) {
    refAmount = positiveAmount(input.refAmount, 'refAmount');
  } else if (input.price && (input.amount !== undefined || input.time !== undefined)) {
    // A new amount or day changes the base-currency value.
    const priced = await input.price({
      currencyCode: target?.currencyCode ?? old.currency_code,
      amount,
      time: input.time ?? new Date(old.time),
    });
    refAmount = positiveAmount(priced, 'refAmount');
  }
  await assertRefundEdit(
    db,
    input.userId,
    { id: input.id, type: old.type, amount: old.amount, currencyCode: old.currency_code },
    { id: input.id, type, amount, currencyCode: target?.currencyCode ?? old.currency_code },
  );
  const originalAmount =
    input.originalAmount === undefined
      ? old.original_amount
      : input.originalAmount === null
        ? null
        : positiveAmount(input.originalAmount, 'originalAmount');
  const originalCurrencyCode =
    input.originalCurrencyCode === undefined ? old.original_currency_code : input.originalCurrencyCode;
  if (input.isPlanned && old.is_planned === 0) throw new PlannedFlipError('a real transaction cannot become planned');
  const planned = input.isPlanned === undefined ? old.is_planned : input.isPlanned ? 1 : 0;
  const excluded = input.excludeFromStats === undefined ? old.exclude_from_stats : input.excludeFromStats ? 1 : 0;
  const trashed = old.deleted_at !== null;

  const contributes = (isPlanned: number) => !trashed && isPlanned === 0;
  const effect = (t: TransactionType, value: string, isPlanned: number) =>
    contributes(isPlanned) ? signedAmount(t, value) : new Big(0);
  const oldEffect = effect(old.type, old.amount, old.is_planned);
  const oldRefEffect = effect(old.type, old.ref_amount, old.is_planned);
  const newEffect = effect(type, amount, planned);
  const newRefEffect = effect(type, refAmount, planned);

  /** Rewrites the row; guarded by the state it was read in and by the CAS statement before it. */
  const rewriteRow = (to: { accountId: string; currencyCode?: string }) =>
    db
      .prepare(
        `UPDATE transactions
         SET account_id = ?, currency_code = COALESCE(?, currency_code), type = ?, amount = ?, ref_amount = ?,
             time = ?, category_id = ?, payee_id = ?, note = ?, is_planned = ?, exclude_from_stats = ?,
             original_amount = ?, original_currency_code = ?,
             updated_at = unixepoch('subsec') * 1000
         WHERE id = ? AND user_id = ? AND is_planned = ? AND (deleted_at IS NOT NULL) = ? AND changes() = 1`,
      )
      .bind(
        to.accountId,
        to.currencyCode ?? null,
        type,
        amount,
        refAmount,
        input.time?.getTime() ?? old.time,
        input.categoryId === undefined ? old.category_id : input.categoryId,
        input.payeeId === undefined ? old.payee_id : input.payeeId,
        input.note === undefined ? old.note : input.note,
        planned,
        excluded,
        originalAmount,
        originalCurrencyCode,
        input.id,
        input.userId,
        old.is_planned,
        trashed ? 1 : 0,
      );

  /** Tag replacement runs before the CAS, guarded by the predicate that makes the CAS fire. */
  const tagsBefore = (guard: CasGuard) =>
    input.tagIds === undefined ? [] : tagStatements(db, { transactionId: input.id, tagIds: input.tagIds, guard });

  if (!target) {
    await withCas(db, {
      accountId: old.account_id,
      userId: input.userId,
      plan: (account) => ({
        delta: newEffect.minus(oldEffect),
        refDelta: newRefEffect.minus(oldRefEffect),
        before: tagsBefore(
          whenCasHolds({ accountId: old.account_id, userId: input.userId, expectedVersion: account.version }),
        ),
        followUps: [rewriteRow({ accountId: old.account_id })],
      }),
    });
    if (contributes(old.is_planned) || contributes(planned)) {
      await rebuildBalances(db, { accountId: old.account_id, userId: input.userId });
    }
    return;
  }

  const targetId = input.accountId!;
  await withCasPair(db, {
    userId: input.userId,
    fromId: old.account_id,
    toId: targetId,
    before: (from, to) =>
      tagsBefore(
        whenCasHolds({
          accountId: old.account_id,
          userId: input.userId,
          expectedVersion: from.version,
          alsoRequire: [{ accountId: targetId, version: to.version }],
        }),
      ),
    // Statement order is fixed: CAS on the source (also asserting the target), CAS on the target, then the row.
    statements: (from, to) => [
      casBalances(db, {
        accountId: old.account_id,
        userId: input.userId,
        current: from.currentBalance.minus(oldEffect),
        refCurrent: from.refCurrentBalance.minus(oldRefEffect),
        expectedVersion: from.version,
        alsoRequire: [{ accountId: targetId, version: to.version }],
      }),
      casBalances(db, {
        accountId: targetId,
        userId: input.userId,
        current: to.currentBalance.plus(newEffect),
        refCurrent: to.refCurrentBalance.plus(newRefEffect),
        expectedVersion: to.version,
        onlyIfPreviousChanged: true,
      }),
      rewriteRow({ accountId: targetId, currencyCode: to.currencyCode }),
    ],
  });
  if (contributes(old.is_planned)) await rebuildBalances(db, { accountId: old.account_id, userId: input.userId });
  if (contributes(planned)) await rebuildBalances(db, { accountId: targetId, userId: input.userId });
}
