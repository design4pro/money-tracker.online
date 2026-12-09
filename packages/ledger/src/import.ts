import Big from 'big.js';

import { positiveAmount, signedAmount, type TransactionType } from './amounts';
import { rebuildBalances } from './balances';
import { abortUnless, isBatchAbort, ledgerStats, readAccount, whenVersionsHold } from './cas';
import { ConcurrencyError, ValidationError } from './errors';

const MAX_ATTEMPTS = 50;

/** Rows one import accepts: it is a single atomic batch, so it has to stay small enough for D1. */
export const MAX_IMPORT_ROWS = 500;

/** Rows per INSERT: each is one JSON parameter, so the statement binds 3 values whatever the row count. */
const ROWS_PER_INSERT = 100;

export interface ImportTransactionRow {
  accountId: string;
  type: TransactionType;
  /** Unsigned, in the account's currency. */
  amount: string;
  /** Unsigned, the same amount in the user's base currency. */
  refAmount: string;
  time: Date;
  categoryId: string | null;
  /** An existing payee of the user, or null; `newPayee` is the name of one to create instead. */
  payeeId: string | null;
  newPayee: string | null;
  /** Existing tags of the user. */
  tagIds: readonly string[];
  /** Names of tags to create (or reuse, when the name exists by now). */
  newTags: readonly string[];
  note: string | null;
  /** Leaves the row out of statistics; it still moves the balance. */
  excludeFromStats?: boolean;
}

export interface ImportTransactionsInput {
  userId: string;
  rows: readonly ImportTransactionRow[];
  /** The caller has checked that every referenced category, payee and tag belongs to the user. */
  newPayees: readonly string[];
  newTags: readonly string[];
}

const newId = () => crypto.randomUUID().replaceAll('-', '');
const lower = (name: string) => name.toLowerCase();

/** `ON CONFLICT DO NOTHING` needs a WHERE after an INSERT ... SELECT; `json_each` of a name list feeds the rows. */
function insertNames(db: D1Database, table: 'payees' | 'tags', userId: string, names: readonly string[]) {
  const rows = names.map((name) => ({ id: newId(), name }));
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    statements.push(
      db
        .prepare(
          `INSERT INTO ${table} (id, user_id, name)
           SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.name') FROM json_each(?) WHERE true
           ON CONFLICT DO NOTHING`,
        )
        .bind(userId, JSON.stringify(rows.slice(i, i + ROWS_PER_INSERT))),
    );
  }
  return statements;
}

/**
 * Imports many transactions as one atomic batch: new payees and tags, the rows with their tags, the import batch
 * that records them for undo, and the new balance of every touched account either all land or none does. Rows go
 * into SQL as JSON expanded with `json_each`, so the parameter count does not grow with the file.
 *
 * The batch starts with a guard that every touched account is still at the version it was read at; when another
 * writer got in between, the whole batch rolls back and the import is read and planned again. The `balances`
 * history is rebuilt once per account after the commit. Returns the id of the import batch and of the new rows.
 */
export async function importTransactions(
  db: D1Database,
  input: ImportTransactionsInput,
): Promise<{ batchId: string; ids: string[] }> {
  const { userId, rows } = input;
  if (rows.length === 0) throw new ValidationError('nothing to import');
  if (rows.length > MAX_IMPORT_ROWS) throw new ValidationError(`at most ${MAX_IMPORT_ROWS} rows per import`);
  const checked = rows.map((row) => ({
    ...row,
    amount: positiveAmount(row.amount, 'amount'),
    refAmount: positiveAmount(row.refAmount, 'refAmount'),
  }));

  // The first spelling of a name wins; rows refer to it whatever case they used.
  const canonical = (names: readonly string[]) => new Map(names.map((name) => [lower(name), name] as const).reverse());
  const payeeName = canonical(input.newPayees);
  const tagName = canonical(input.newTags);
  const payees = [...new Set(payeeName.values())];
  const tags = [...new Set(tagName.values())];

  const accountIds = [...new Set(checked.map((row) => row.accountId))];
  const batchId = newId();
  const ids = checked.map(newId);

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    ledgerStats.attempts++;
    const read = await Promise.all(accountIds.map((id) => readAccount(db, id, userId)));
    const accounts = new Map(accountIds.map((id, i) => [id, read[i]!]));

    const moved = new Map(accountIds.map((id) => [id, { delta: new Big(0), refDelta: new Big(0) }]));
    for (const row of checked) {
      const total = moved.get(row.accountId)!;
      total.delta = total.delta.plus(signedAmount(row.type, row.amount));
      total.refDelta = total.refDelta.plus(signedAmount(row.type, row.refAmount));
    }

    const payload = checked.map((row, i) => ({
      id: ids[i],
      account: row.accountId,
      currency: accounts.get(row.accountId)!.currencyCode,
      category: row.categoryId,
      payee: row.payeeId,
      newPayee: row.newPayee ? (payeeName.get(lower(row.newPayee)) ?? row.newPayee) : null,
      type: row.type,
      amount: row.amount,
      refAmount: row.refAmount,
      time: row.time.getTime(),
      note: row.note,
      exclude: row.excludeFromStats ? 1 : 0,
      tags: [...new Set(row.tagIds)],
      newTags: [...new Set(row.newTags.map((name) => tagName.get(lower(name)) ?? name))],
    }));

    const statements: D1PreparedStatement[] = [
      abortUnless(db, whenVersionsHold(userId, new Map([...accounts].map(([id, a]) => [id, a.version])))),
      ...insertNames(db, 'payees', userId, payees),
      ...insertNames(db, 'tags', userId, tags),
    ];
    for (let i = 0; i < payload.length; i += ROWS_PER_INSERT) {
      const part = JSON.stringify(payload.slice(i, i + ROWS_PER_INSERT));
      statements.push(
        db
          .prepare(
            `INSERT INTO transactions
               (id, user_id, account_id, category_id, payee_id, currency_code, amount, ref_amount, type, time, note,
                exclude_from_stats)
             SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.account'), json_extract(value, '$.category'),
                    COALESCE(json_extract(value, '$.payee'),
                             (SELECT id FROM payees WHERE user_id = ? AND name = json_extract(value, '$.newPayee'))),
                    json_extract(value, '$.currency'), json_extract(value, '$.amount'),
                    json_extract(value, '$.refAmount'), json_extract(value, '$.type'), json_extract(value, '$.time'),
                    json_extract(value, '$.note'), json_extract(value, '$.exclude')
             FROM json_each(?)`,
          )
          .bind(userId, userId, part),
        db
          .prepare(
            `INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id)
             SELECT json_extract(r.value, '$.id'), t.value
             FROM json_each(?) r, json_each(r.value, '$.tags') t
             UNION
             SELECT json_extract(r.value, '$.id'), tags.id
             FROM json_each(?) r, json_each(r.value, '$.newTags') n
             JOIN tags ON tags.user_id = ? AND tags.name = n.value`,
          )
          .bind(part, part, userId),
      );
    }
    statements.push(
      db
        .prepare('INSERT INTO import_batches (id, user_id, row_count) VALUES (?, ?, ?)')
        .bind(batchId, userId, rows.length),
    );
    for (let i = 0; i < ids.length; i += ROWS_PER_INSERT) {
      statements.push(
        db
          .prepare(
            `INSERT INTO import_batch_transactions (batch_id, transaction_id)
             SELECT ?, value FROM json_each(?)`,
          )
          .bind(batchId, JSON.stringify(ids.slice(i, i + ROWS_PER_INSERT))),
      );
    }
    for (const [id, account] of accounts) {
      const move = moved.get(id)!;
      statements.push(
        db
          .prepare(
            `UPDATE accounts
             SET current_balance = ?, ref_current_balance = ?, version = version + 1,
                 updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ?`,
          )
          .bind(
            account.currentBalance.plus(move.delta).toFixed(),
            account.refCurrentBalance.plus(move.refDelta).toFixed(),
            id,
            userId,
          ),
      );
    }

    try {
      await db.batch(statements);
    } catch (error) {
      if (isBatchAbort(error)) continue;
      throw error;
    }
    ledgerStats.writes++;
    await Promise.all(accountIds.map((accountId) => rebuildBalances(db, { accountId, userId })));
    return { batchId, ids };
  }
  throw new ConcurrencyError(`import: gave up after ${MAX_ATTEMPTS} attempts`);
}
