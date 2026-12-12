import Big from 'big.js';

import { normalizeMoney } from '@mt/db';

import { positiveAmount, signedAmount, utcDay, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { casBalances, ledgerStats, readAccount, withCasPair, withCasSet } from './cas';
import { ConcurrencyError, ConflictError, NotFoundError, ValidationError } from './errors';
import { dissolveUndersizedGroups, regroupLinkedLegs } from './groups';

const MAX_ATTEMPTS = 50;

export interface CreateTransferInput {
  userId: string;
  fromAccountId: string;
  toAccountId: string;
  /** Unsigned, leaves `fromAccountId` in its currency. */
  fromAmount: string;
  /** Unsigned, arrives on `toAccountId` in its currency. */
  toAmount: string;
  /** Unsigned, the transferred value in the user's base currency (both legs mirror it). */
  refAmount: string;
  time: Date;
  note?: string | null;
}

/**
 * Atomic transfer: an expense leg on the source and an income leg on the target, linked by a shared transfer id.
 * The first CAS also asserts the version of the other account, so it either fires for both accounts or for neither,
 * and the target's CAS right after it cannot lose.
 */
export async function createTransfer(
  db: D1Database,
  input: CreateTransferInput,
): Promise<{ transferId: string; fromTransactionId: string; toTransactionId: string }> {
  if (input.fromAccountId === input.toAccountId) throw new ValidationError('a transfer needs two different accounts');
  const fromAmount = positiveAmount(input.fromAmount, 'fromAmount');
  const toAmount = positiveAmount(input.toAmount, 'toAmount');
  const refAmount = positiveAmount(input.refAmount, 'refAmount');
  const ids = {
    transferId: crypto.randomUUID().replaceAll('-', ''),
    fromTransactionId: crypto.randomUUID().replaceAll('-', ''),
    toTransactionId: crypto.randomUUID().replaceAll('-', ''),
  };
  const time = input.time.getTime();

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    ledgerStats.attempts++;
    const [from, to] = await Promise.all([
      readAccount(db, input.fromAccountId, input.userId),
      readAccount(db, input.toAccountId, input.userId),
    ]);

    const insertLeg = (p: { id: string; accountId: string; currencyCode: string; type: string; amount: string }) =>
      db
        .prepare(
          `INSERT INTO transactions
             (id, user_id, account_id, currency_code, amount, ref_amount, type, time, note,
              transfer_nature, transfer_id)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'transfer_between_user_accounts', ? WHERE changes() = 1`,
        )
        .bind(
          p.id,
          input.userId,
          p.accountId,
          p.currencyCode,
          p.amount,
          refAmount,
          p.type,
          time,
          input.note ?? null,
          ids.transferId,
        );

    const results = await db.batch([
      db
        .prepare(
          `UPDATE accounts
           SET current_balance = ?, ref_current_balance = ?, version = version + 1,
               updated_at = unixepoch('subsec') * 1000
           WHERE id = ? AND user_id = ? AND version = ?
             AND (SELECT version FROM accounts WHERE id = ? AND user_id = ?) = ?`,
        )
        .bind(
          from.currentBalance.minus(fromAmount).toFixed(),
          from.refCurrentBalance.minus(refAmount).toFixed(),
          input.fromAccountId,
          input.userId,
          from.version,
          input.toAccountId,
          input.userId,
          to.version,
        ),
      // Runs only if the first statement matched: changes() is the row count of the previous statement.
      db
        .prepare(
          `UPDATE accounts
           SET current_balance = ?, ref_current_balance = ?, version = version + 1,
               updated_at = unixepoch('subsec') * 1000
           WHERE id = ? AND user_id = ? AND version = ? AND changes() = 1`,
        )
        .bind(
          to.currentBalance.plus(toAmount).toFixed(),
          to.refCurrentBalance.plus(refAmount).toFixed(),
          input.toAccountId,
          input.userId,
          to.version,
        ),
      insertLeg({
        id: ids.fromTransactionId,
        accountId: input.fromAccountId,
        currencyCode: from.currencyCode,
        type: 'expense',
        amount: fromAmount,
      }),
      insertLeg({
        id: ids.toTransactionId,
        accountId: input.toAccountId,
        currencyCode: to.currencyCode,
        type: 'income',
        amount: toAmount,
      }),
    ]);

    if (results[0]!.meta.changes === 1) {
      ledgerStats.writes++;
      await Promise.all([
        rebuildBalances(db, { accountId: input.fromAccountId, userId: input.userId }),
        rebuildBalances(db, { accountId: input.toAccountId, userId: input.userId }),
      ]);
      return ids;
    }
  }
  throw new ConcurrencyError('transfer: gave up');
}

interface TransferLeg {
  id: string;
  account_id: string;
  type: TransactionType;
  amount: string;
  ref_amount: string;
  deleted_at: number | null;
}

/**
 * Moves both legs of a transfer to the trash, or back, in one atomic batch: the source and the target balance
 * change together or not at all. Idempotent when the transfer is already in the wanted state.
 */
export async function setTransferTrashed(
  db: D1Database,
  p: { userId: string; transferId: string; trashed: boolean },
): Promise<void> {
  const { results: legs } = await db
    .prepare(
      `SELECT id, account_id, type, amount, ref_amount, deleted_at FROM transactions
       WHERE transfer_id = ? AND user_id = ?`,
    )
    .bind(p.transferId, p.userId)
    .all<TransferLeg>();
  const expense = legs.find((leg) => leg.type === 'expense');
  const income = legs.find((leg) => leg.type === 'income');
  if (!expense || !income) throw new NotFoundError(`transfer ${p.transferId}`);
  if (legs.every((leg) => (leg.deleted_at !== null) === p.trashed)) return;

  // Trashing withdraws the legs from the balances; restoring applies them again.
  const direction = p.trashed ? -1 : 1;
  const effect = (leg: TransferLeg) => signedAmount(leg.type, leg.amount).times(direction);
  const refEffect = (leg: TransferLeg) => signedAmount(leg.type, leg.ref_amount).times(direction);

  await withCasPair(db, {
    userId: p.userId,
    fromId: expense.account_id,
    toId: income.account_id,
    statements: (from, to) => [
      casBalances(db, {
        accountId: expense.account_id,
        userId: p.userId,
        current: from.currentBalance.plus(effect(expense)),
        refCurrent: from.refCurrentBalance.plus(refEffect(expense)),
        expectedVersion: from.version,
        alsoRequire: [{ accountId: income.account_id, version: to.version }],
      }),
      casBalances(db, {
        accountId: income.account_id,
        userId: p.userId,
        current: to.currentBalance.plus(effect(income)),
        refCurrent: to.refCurrentBalance.plus(refEffect(income)),
        expectedVersion: to.version,
        onlyIfPreviousChanged: true,
      }),
      db
        .prepare(
          `UPDATE transactions
           SET deleted_at = ${p.trashed ? "unixepoch('subsec') * 1000" : 'NULL'}, updated_at = unixepoch('subsec') * 1000
           WHERE transfer_id = ? AND user_id = ? AND deleted_at IS ${p.trashed ? '' : 'NOT '}NULL AND changes() = 1`,
        )
        .bind(p.transferId, p.userId),
    ],
  });
  await Promise.all([
    rebuildBalances(db, { accountId: expense.account_id, userId: p.userId }),
    rebuildBalances(db, { accountId: income.account_id, userId: p.userId }),
  ]);
}

export interface TransferLegAmount {
  /** Currency the leg is in after the edit. */
  currencyCode: string;
  /** Fractional digits of `currencyCode`. */
  decimals: number;
  /** Amount and currency stored on the leg before the edit. */
  storedAmount: string;
  storedCurrencyCode: string;
  /** Amount the client sent for this leg, if any. */
  sentAmount?: string;
}

/** A stored amount carried over to the edited leg; rounded half-up when the leg moves to another currency. */
function keptAmount(leg: TransferLegAmount, field: string): string {
  if (leg.currencyCode === leg.storedCurrencyCode) return leg.storedAmount;
  const rounded = new Big(leg.storedAmount).round(leg.decimals, Big.roundHalfUp);
  if (rounded.lte(0)) throw new ValidationError(`${field} rounds to zero in ${leg.currencyCode}; send ${field}`);
  return positiveAmount(rounded.toFixed(), field);
}

/**
 * The amounts of both legs after an edit.
 * One currency: both legs carry the same amount, so one sent amount sets both; with none sent, the source amount
 * is kept. Two currencies: changing an amount needs both amounts; with none sent, each leg keeps its own.
 */
export function resolveTransferAmounts(
  from: TransferLegAmount,
  to: TransferLegAmount,
): { fromAmount: string; toAmount: string } {
  const sentFrom = from.sentAmount === undefined ? undefined : positiveAmount(from.sentAmount, 'fromAmount');
  const sentTo = to.sentAmount === undefined ? undefined : positiveAmount(to.sentAmount, 'toAmount');

  if (from.currencyCode === to.currencyCode) {
    if (sentFrom !== undefined && sentTo !== undefined && !new Big(sentFrom).eq(sentTo)) {
      throw new ValidationError('in one currency both legs carry the same amount');
    }
    const amount = sentFrom ?? sentTo ?? keptAmount(from, 'fromAmount');
    return { fromAmount: amount, toAmount: amount };
  }
  if (sentFrom !== undefined && sentTo !== undefined) return { fromAmount: sentFrom, toAmount: sentTo };
  if (sentFrom !== undefined || sentTo !== undefined) {
    throw new ValidationError('fromAmount and toAmount are both needed when the accounts use different currencies');
  }
  return { fromAmount: keptAmount(from, 'fromAmount'), toAmount: keptAmount(to, 'toAmount') };
}

export interface UpdateTransferInput {
  userId: string;
  transferId: string;
  /** Only the given fields change. The expense leg stays the source and the income leg the target. */
  fromAccountId?: string;
  toAccountId?: string;
  fromAmount?: string;
  toAmount?: string;
  /** The source amount in the base currency, written to both legs. */
  refAmount?: string;
  /** Written to both legs; left out, each leg keeps its own (a linked transfer's legs may differ). */
  time?: Date;
  /** Written to both legs; left out, each leg keeps its own (a linked transfer's legs may differ). */
  note?: string | null;
  /**
   * Prices the source amount in the base currency at a leg's day; called only when the refs must change and none
   * was sent.
   */
  price: (p: { currencyCode: string; amount: string; time: Date }) => Promise<string>;
}

interface StoredLeg {
  id: string;
  account_id: string;
  currency_code: string;
  type: TransactionType;
  amount: string;
  ref_amount: string;
  time: number;
  note: string | null;
  deleted_at: number | null;
}

/** What one leg holds after an edit. */
interface EditedLeg {
  accountId: string;
  currencyCode: string;
  amount: string;
  refAmount: string;
  time: number;
  note: string | null;
}

/** Both legs of a transfer that is not in the trash; `action` names what the trash refuses ("edited"). */
async function readLiveLegs(
  db: D1Database,
  userId: string,
  transferId: string,
  action: 'edited' | 'unlinked' = 'edited',
): Promise<{ expense: StoredLeg; income: StoredLeg }> {
  const { results } = await db
    .prepare(
      `SELECT id, account_id, currency_code, type, amount, ref_amount, time, note, deleted_at FROM transactions
       WHERE transfer_id = ? AND user_id = ?`,
    )
    .bind(transferId, userId)
    .all<StoredLeg>();
  const expense = results.find((leg) => leg.type === 'expense');
  const income = results.find((leg) => leg.type === 'income');
  if (!expense || !income) throw new NotFoundError(`transfer ${transferId}`);
  if (expense.deleted_at !== null || income.deleted_at !== null) {
    throw new ValidationError(`a transfer in the trash cannot be ${action}; restore it first`);
  }
  return { expense, income };
}

/** The source and target account after the edit. */
function editedAccounts(
  input: UpdateTransferInput,
  legs: { expense: StoredLeg; income: StoredLeg },
): { fromId: string; toId: string } {
  const fromId = input.fromAccountId ?? legs.expense.account_id;
  const toId = input.toAccountId ?? legs.income.account_id;
  if (fromId === toId) throw new ValidationError('a transfer needs two different accounts');
  return { fromId, toId };
}

async function currencyDecimals(db: D1Database, from: string, to: string): Promise<Map<string, number>> {
  const { results } = await db
    .prepare('SELECT code, decimals FROM currencies WHERE code IN (?, ?)')
    .bind(from, to)
    .all<{ code: string; decimals: number }>();
  const decimals = new Map(results.map((row) => [row.code, row.decimals]));
  for (const code of [from, to]) if (!decimals.has(code)) throw new NotFoundError(`currency ${code}`);
  return decimals;
}

const sameMoney = (a: string, b: string) => new Big(a).eq(b);

/**
 * Edits a whole transfer: both accounts, both amounts, the date and the note. Both legs and up to four account
 * balances change in one atomic batch. The batch also checks that the legs are still exactly as they were read,
 * so a leg changed by another writer makes it write nothing and retry. A date or note left out stays as each leg
 * has it. Unless `refAmount` is sent, each leg's ref amount is recomputed through `price` as the source amount at
 * that leg's own UTC day when the source amount, its currency or either leg's day changes.
 * Every touched account's history is rebuilt afterwards. An edit that changes nothing writes nothing.
 */
export async function updateTransfer(db: D1Database, input: UpdateTransferInput): Promise<void> {
  const read = await readLiveLegs(db, input.userId, input.transferId);
  const accounts = editedAccounts(input, read);
  const accountIds = [...new Set([read.expense.account_id, read.income.account_id, accounts.fromId, accounts.toId])];

  const wrote = await withCasSet(db, {
    userId: input.userId,
    accountIds,
    plan: async (states) => {
      const { expense, income } = await readLiveLegs(db, input.userId, input.transferId);
      if (!states.has(expense.account_id) || !states.has(income.account_id)) {
        throw new ConcurrencyError(`transfer ${input.transferId}: its legs moved to other accounts during the edit`);
      }
      const { fromId, toId } = editedAccounts(input, { expense, income });
      const fromCurrency = states.get(fromId)!.currencyCode;
      const toCurrency = states.get(toId)!.currencyCode;
      const decimals = await currencyDecimals(db, fromCurrency, toCurrency);
      const { fromAmount, toAmount } = resolveTransferAmounts(
        {
          currencyCode: fromCurrency,
          decimals: decimals.get(fromCurrency)!,
          storedAmount: expense.amount,
          storedCurrencyCode: expense.currency_code,
          sentAmount: input.fromAmount,
        },
        {
          currencyCode: toCurrency,
          decimals: decimals.get(toCurrency)!,
          storedAmount: income.amount,
          storedCurrencyCode: income.currency_code,
          sentAmount: input.toAmount,
        },
      );
      // A field left out keeps each leg's own value: a linked transfer's legs may differ in date and note.
      const fromTime = input.time?.getTime() ?? expense.time;
      const toTime = input.time?.getTime() ?? income.time;
      const fromNote = input.note === undefined ? expense.note : input.note;
      const toNote = input.note === undefined ? income.note : input.note;
      const dayOf = (time: number) => utcDay(new Date(time));

      let fromRef = expense.ref_amount;
      let toRef = income.ref_amount;
      if (input.refAmount !== undefined) {
        fromRef = toRef = positiveAmount(input.refAmount, 'refAmount');
      } else if (
        fromCurrency !== expense.currency_code ||
        !sameMoney(fromAmount, expense.amount) ||
        dayOf(fromTime) !== dayOf(expense.time) ||
        dayOf(toTime) !== dayOf(income.time)
      ) {
        // Each leg is the source amount at its own day's rate; legs on one day share the value.
        const priceAt = async (time: number) =>
          positiveAmount(
            await input.price({ currencyCode: fromCurrency, amount: fromAmount, time: new Date(time) }),
            'refAmount',
          );
        fromRef = await priceAt(fromTime);
        toRef = dayOf(toTime) === dayOf(fromTime) ? fromRef : await priceAt(toTime);
      }

      const fromLeg: EditedLeg = {
        accountId: fromId,
        currencyCode: fromCurrency,
        amount: fromAmount,
        refAmount: fromRef,
        time: fromTime,
        note: fromNote,
      };
      const toLeg: EditedLeg = {
        accountId: toId,
        currencyCode: toCurrency,
        amount: toAmount,
        refAmount: toRef,
        time: toTime,
        note: toNote,
      };
      const unchanged = (leg: StoredLeg, edited: EditedLeg) =>
        leg.account_id === edited.accountId &&
        leg.currency_code === edited.currencyCode &&
        sameMoney(leg.amount, edited.amount) &&
        sameMoney(leg.ref_amount, edited.refAmount) &&
        leg.time === edited.time &&
        leg.note === edited.note;
      if (unchanged(expense, fromLeg) && unchanged(income, toLeg)) return null;

      // Undo both stored legs, then apply the edited ones; a swap or a shared account adds up per id.
      const deltas = new Map<string, { delta: Big; refDelta: Big }>();
      const add = (accountId: string, amount: string, ref: string, sign: 1 | -1) => {
        const current = deltas.get(accountId) ?? { delta: new Big(0), refDelta: new Big(0) };
        deltas.set(accountId, {
          delta: current.delta.plus(new Big(amount).times(sign)),
          refDelta: current.refDelta.plus(new Big(ref).times(sign)),
        });
      };
      add(expense.account_id, expense.amount, expense.ref_amount, 1);
      add(income.account_id, income.amount, income.ref_amount, -1);
      add(fromLeg.accountId, fromLeg.amount, fromLeg.refAmount, -1);
      add(toLeg.accountId, toLeg.amount, toLeg.refAmount, 1);

      const rewriteLeg = (leg: StoredLeg, edited: EditedLeg) =>
        db
          .prepare(
            `UPDATE transactions
             SET account_id = ?, currency_code = ?, amount = ?, ref_amount = ?, time = ?, note = ?,
                 updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND transfer_id = ? AND changes() = 1`,
          )
          .bind(
            edited.accountId,
            edited.currencyCode,
            edited.amount,
            edited.refAmount,
            edited.time,
            edited.note,
            leg.id,
            input.userId,
            input.transferId,
          );

      const asRead = (leg: StoredLeg) => [leg.id, leg.account_id, leg.amount, leg.ref_amount, leg.time];
      return {
        deltas,
        // The legs are exactly as read and still live, so the deltas above undo what is really stored and each
        // ref amount was priced at the day the leg really has.
        guard: {
          sql: `(SELECT COUNT(*) FROM transactions
                 WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NULL
                   AND ((id = ? AND account_id = ? AND amount = ? AND ref_amount = ? AND time = ?)
                     OR (id = ? AND account_id = ? AND amount = ? AND ref_amount = ? AND time = ?))) = 2`,
          params: [input.transferId, input.userId, ...asRead(expense), ...asRead(income)],
        },
        followUps: [rewriteLeg(expense, fromLeg), rewriteLeg(income, toLeg)],
      };
    },
  });

  if (wrote) {
    await Promise.all(accountIds.map((accountId) => rebuildBalances(db, { accountId, userId: input.userId })));
  }
}

export interface LinkTransferInput {
  userId: string;
  /** Becomes the source leg. */
  expenseId: string;
  /** Becomes the target leg. */
  incomeId: string;
  /** The value of `amount` in the base currency on the day of `time`, or `null` when there is no rate for it. */
  price: (p: { currencyCode: string; amount: string; time: Date }) => Promise<string | null>;
}

/** A transaction asked to become a leg, with what the link checks. */
interface LinkCandidate {
  id: string;
  account_id: string;
  currency_code: string;
  type: TransactionType;
  amount: string;
  ref_amount: string;
  time: number;
  is_planned: number;
  deleted_at: number | null;
  transfer_id: string | null;
  has_splits: number;
  refund_linked: number;
}

/** What decides whether two transactions can be linked as a transfer. */
export interface LinkSide {
  id: string;
  type: TransactionType;
  accountId: string;
  isPlanned: boolean;
  trashed: boolean;
  hasSplits: boolean;
  /** Either side of a refund link; a transaction is never both that and a transfer leg. */
  refundLinked: boolean;
  transferId: string | null;
}

/**
 * Why the two cannot become the source and target legs of one transfer, or `null` when they can. The one statement of
 * these rules: `linkTransfer` throws the answer, and transfer recommendations offer only rows it answers `null` for.
 */
export function linkRefusal(expense: LinkSide, income: LinkSide): ValidationError | ConflictError | null {
  if (expense.type !== 'expense' || income.type !== 'income') {
    return new ValidationError('a transfer links one expense and one income');
  }
  if (expense.accountId === income.accountId) return new ValidationError('a transfer needs two different accounts');
  for (const side of [expense, income]) {
    if (side.isPlanned)
      return new ValidationError(`transaction ${side.id} is planned; planned transactions cannot be linked`);
    if (side.trashed) return new ValidationError(`transaction ${side.id} is in the trash`);
    if (side.hasSplits)
      return new ValidationError(`transaction ${side.id} is split; split transactions cannot be linked`);
    if (side.refundLinked)
      return new ValidationError(`transaction ${side.id} has refund links; remove its refund links first`);
  }
  for (const side of [expense, income]) {
    if (side.transferId !== null) return new ConflictError(`transaction ${side.id} is already part of a transfer`);
  }
  return null;
}

const linkSide = (row: LinkCandidate): LinkSide => ({
  id: row.id,
  type: row.type,
  accountId: row.account_id,
  isPlanned: row.is_planned !== 0,
  trashed: row.deleted_at !== null,
  hasSplits: row.has_splits !== 0,
  refundLinked: row.refund_linked !== 0,
  transferId: row.transfer_id,
});

const HAS_REFUND_LINK = `EXISTS (SELECT 1 FROM refund_links r
  WHERE r.user_id = transactions.user_id AND (r.original_id = transactions.id OR r.refund_id = transactions.id))`;

/** The expense and the income to link, read fresh and checked: 404, then 422, then 409. */
async function readLinkRows(
  db: D1Database,
  input: LinkTransferInput,
): Promise<{ expense: LinkCandidate; income: LinkCandidate }> {
  const { results } = await db
    .prepare(
      `SELECT id, account_id, currency_code, type, amount, ref_amount, time, is_planned, deleted_at, transfer_id,
              EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = transactions.id) AS has_splits,
              ${HAS_REFUND_LINK} AS refund_linked
       FROM transactions
       WHERE id IN (?, ?) AND user_id = ?`,
    )
    .bind(input.expenseId, input.incomeId, input.userId)
    .all<LinkCandidate>();
  const expense = results.find((row) => row.id === input.expenseId);
  const income = results.find((row) => row.id === input.incomeId);
  if (!expense) throw new NotFoundError(`transaction ${input.expenseId}`);
  if (!income) throw new NotFoundError(`transaction ${input.incomeId}`);

  const refusal = linkRefusal(linkSide(expense), linkSide(income));
  if (refusal) throw refusal;
  return { expense, income };
}

/**
 * Makes an existing expense and an existing income the source and target legs of one new transfer, and moves their
 * group membership with it (see `regroupLinkedLegs`). Both rows keep everything else they carry; only the income
 * leg's ref amount changes, to the expense amount priced at the income's own day (the transfer rule a base currency
 * change applies), and the income account's base-currency balance moves by the difference. Without a rate for that
 * day the income keeps its ref amount. Answers the new transfer id.
 */
export async function linkTransfer(db: D1Database, input: LinkTransferInput): Promise<{ transferId: string }> {
  const transferId = crypto.randomUUID().replaceAll('-', '');
  const incomeAccountId = (await readLinkRows(db, input)).income.account_id;

  await withCasSet(db, {
    userId: input.userId,
    accountIds: [incomeAccountId],
    plan: async (states) => {
      const { expense, income } = await readLinkRows(db, input);
      if (!states.has(income.account_id)) {
        throw new ConcurrencyError(`transaction ${income.id}: it moved to another account during the link`);
      }
      const priced = await input.price({
        currencyCode: expense.currency_code,
        amount: expense.amount,
        time: new Date(income.time),
      });
      // Stored as priced, as a base currency change stores it, so the next change keeps the value.
      const refAmount = priced === null ? income.ref_amount : normalizeMoney(priced);
      /** Makes the row a leg; a `null` ref keeps the stored one. */
      const markAsLeg = (id: string, ref: string | null) =>
        db
          .prepare(
            `UPDATE transactions
             SET transfer_id = ?, transfer_nature = 'transfer_between_user_accounts', ref_amount = COALESCE(?, ref_amount),
                 updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND changes() = 1`,
          )
          .bind(transferId, ref, id, input.userId);
      const asRead = (row: LinkCandidate) => [row.id, row.account_id, row.type, row.amount, row.ref_amount];
      return {
        deltas: new Map([
          [income.account_id, { delta: new Big(0), refDelta: new Big(refAmount).minus(income.ref_amount) }],
        ]),
        // Both rows are still exactly as read, live, real, unsplit, without refund links and not a leg, so the delta is
        // taken from what is stored.
        guard: {
          sql: `(SELECT COUNT(*) FROM transactions
                 WHERE user_id = ? AND deleted_at IS NULL AND is_planned = 0 AND transfer_id IS NULL
                   AND NOT EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = transactions.id)
                   AND NOT ${HAS_REFUND_LINK}
                   AND ((id = ? AND account_id = ? AND type = ? AND amount = ? AND ref_amount = ?)
                     OR (id = ? AND account_id = ? AND type = ? AND amount = ? AND ref_amount = ?))) = 2`,
          params: [input.userId, ...asRead(expense), ...asRead(income)],
        },
        followUps: [
          markAsLeg(expense.id, null),
          markAsLeg(income.id, refAmount),
          ...regroupLinkedLegs(db, { ...input, transferId }),
        ],
      };
    },
  });
  await rebuildBalances(db, { accountId: incomeAccountId, userId: input.userId });
  return { transferId };
}

export interface UnlinkTransferInput {
  userId: string;
  transferId: string;
  /** The value of `amount` in the base currency on the day of `time`, or `null` when there is no rate for it. */
  price: (p: { currencyCode: string; amount: string; time: Date }) => Promise<string | null>;
}

/**
 * Turns a transfer that is not in the trash, created or linked, back into an ordinary expense and income. Both rows
 * keep everything they carry except the transfer fields. The expense keeps its ref amount; the income's becomes its
 * own amount priced at its own day, and the income account's base-currency balance moves by the difference. Without
 * a rate for that day the income keeps its ref amount. Answers both ids.
 */
export async function unlinkTransfer(
  db: D1Database,
  input: UnlinkTransferInput,
): Promise<{ expenseId: string; incomeId: string }> {
  const read = await readLiveLegs(db, input.userId, input.transferId, 'unlinked');
  const incomeAccountId = read.income.account_id;

  await withCasSet(db, {
    userId: input.userId,
    accountIds: [incomeAccountId],
    plan: async (states) => {
      const { expense, income } = await readLiveLegs(db, input.userId, input.transferId, 'unlinked');
      if (!states.has(income.account_id)) {
        throw new ConcurrencyError(`transfer ${input.transferId}: its income leg moved to another account`);
      }
      const priced = await input.price({
        currencyCode: income.currency_code,
        amount: income.amount,
        time: new Date(income.time),
      });
      // Stored as priced, as a base currency change stores it, so the next change keeps the value.
      const refAmount = priced === null ? income.ref_amount : normalizeMoney(priced);
      /** Makes the row an ordinary transaction; a `null` ref keeps the stored one. */
      const unmark = (leg: StoredLeg, ref: string | null) =>
        db
          .prepare(
            `UPDATE transactions
             SET transfer_id = NULL, transfer_nature = 'not_transfer', ref_amount = COALESCE(?, ref_amount),
                 updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND transfer_id = ? AND changes() = 1`,
          )
          .bind(ref, leg.id, input.userId, input.transferId);
      return {
        deltas: new Map([
          [income.account_id, { delta: new Big(0), refDelta: new Big(refAmount).minus(income.ref_amount) }],
        ]),
        // Both legs are still exactly as read and live, so the delta is taken from what is stored.
        guard: {
          sql: `(SELECT COUNT(*) FROM transactions
                 WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NULL
                   AND ((id = ? AND account_id = ? AND amount = ? AND ref_amount = ?)
                     OR (id = ? AND account_id = ? AND amount = ? AND ref_amount = ?))) = 2`,
          params: [
            input.transferId,
            input.userId,
            ...[expense, income].flatMap((leg) => [leg.id, leg.account_id, leg.amount, leg.ref_amount]),
          ],
        },
        followUps: [unmark(expense, null), unmark(income, refAmount)],
      };
    },
  });
  await rebuildBalances(db, { accountId: incomeAccountId, userId: input.userId });
  return { expenseId: read.expense.id, incomeId: read.income.id };
}

/**
 * Deletes a trashed transfer for good, both legs together; their tags and splits go with them. Trashed rows count
 * towards no balance, so no balance moves.
 */
export async function deleteTrashedTransfer(db: D1Database, p: { userId: string; transferId: string }): Promise<void> {
  const { results: legs } = await db
    .prepare('SELECT id, deleted_at FROM transactions WHERE transfer_id = ? AND user_id = ?')
    .bind(p.transferId, p.userId)
    .all<{ id: string; deleted_at: number | null }>();
  if (legs.length === 0) throw new NotFoundError(`transfer ${p.transferId}`);
  if (legs.some((leg) => leg.deleted_at === null)) {
    throw new ConflictError('only a transfer in the trash can be deleted');
  }
  await db.batch([
    db
      .prepare(
        `DELETE FROM transactions
         WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM transactions WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NULL)`,
      )
      .bind(p.transferId, p.userId, p.transferId, p.userId),
    dissolveUndersizedGroups(db, p.userId),
  ]);
}
