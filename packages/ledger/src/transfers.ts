import { positiveAmount, signedAmount, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { casBalances, ledgerStats, readAccount, withCasPair } from './cas';
import { ConcurrencyError, NotFoundError, ValidationError } from './errors';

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
