import Big from 'big.js';

import { positiveAmount, signedAmount, utcDay, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { casBalances, ledgerStats, readAccount, withCasPair, withCasSet } from './cas';
import { ConcurrencyError, ConflictError, NotFoundError, ValidationError } from './errors';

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
  /** The source amount in the base currency, the same on both legs. */
  refAmount?: string;
  time?: Date;
  /** Written to both legs. Nothing else changes a leg's note, so both legs always carry the same one. */
  note?: string | null;
  /** Prices the source amount in the base currency; called only when the ref must change and none was sent. */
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

/** Both legs of a transfer that is not in the trash. */
async function readLiveLegs(
  db: D1Database,
  userId: string,
  transferId: string,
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
    throw new ValidationError('a transfer in the trash cannot be edited; restore it first');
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
 * so a leg changed by another writer makes it write nothing and retry. The ref amount is recomputed through
 * `price` when the source amount, its currency or its UTC day changes, unless `refAmount` is sent.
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
      const time = input.time?.getTime() ?? expense.time;
      const note = input.note === undefined ? expense.note : input.note;

      let refAmount = expense.ref_amount;
      if (input.refAmount !== undefined) {
        refAmount = positiveAmount(input.refAmount, 'refAmount');
      } else if (
        fromCurrency !== expense.currency_code ||
        !sameMoney(fromAmount, expense.amount) ||
        utcDay(new Date(time)) !== utcDay(new Date(expense.time))
      ) {
        const priced = await input.price({ currencyCode: fromCurrency, amount: fromAmount, time: new Date(time) });
        refAmount = positiveAmount(priced, 'refAmount');
      }

      const unchanged = (leg: StoredLeg, accountId: string, currencyCode: string, amount: string) =>
        leg.account_id === accountId &&
        leg.currency_code === currencyCode &&
        sameMoney(leg.amount, amount) &&
        sameMoney(leg.ref_amount, refAmount) &&
        leg.time === time &&
        leg.note === note;
      if (unchanged(expense, fromId, fromCurrency, fromAmount) && unchanged(income, toId, toCurrency, toAmount)) {
        return null;
      }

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
      add(fromId, fromAmount, refAmount, -1);
      add(toId, toAmount, refAmount, 1);

      const rewriteLeg = (leg: StoredLeg, accountId: string, currencyCode: string, amount: string) =>
        db
          .prepare(
            `UPDATE transactions
             SET account_id = ?, currency_code = ?, amount = ?, ref_amount = ?, time = ?, note = ?,
                 updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ? AND transfer_id = ? AND changes() = 1`,
          )
          .bind(accountId, currencyCode, amount, refAmount, time, note, leg.id, input.userId, input.transferId);

      return {
        deltas,
        // The legs are exactly as read and still live, so the deltas above undo what is really stored.
        guard: {
          sql: `(SELECT COUNT(*) FROM transactions
                 WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NULL
                   AND ((id = ? AND account_id = ? AND amount = ? AND ref_amount = ?)
                     OR (id = ? AND account_id = ? AND amount = ? AND ref_amount = ?))) = 2`,
          params: [
            input.transferId,
            input.userId,
            expense.id,
            expense.account_id,
            expense.amount,
            expense.ref_amount,
            income.id,
            income.account_id,
            income.amount,
            income.ref_amount,
          ],
        },
        followUps: [
          rewriteLeg(expense, fromId, fromCurrency, fromAmount),
          rewriteLeg(income, toId, toCurrency, toAmount),
        ],
      };
    },
  });

  if (wrote) {
    await Promise.all(accountIds.map((accountId) => rebuildBalances(db, { accountId, userId: input.userId })));
  }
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
  await db
    .prepare(
      `DELETE FROM transactions
       WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM transactions WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NULL)`,
    )
    .bind(p.transferId, p.userId, p.transferId, p.userId)
    .run();
}
