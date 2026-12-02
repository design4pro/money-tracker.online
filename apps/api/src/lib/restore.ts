import { eq, getTableColumns, type Table } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

import { schema } from '@mt/db';

import type { Db } from './db';
import { BACKUP_FORMAT, BACKUP_VERSION } from './user-data';

/** Total rows one restore accepts: it is one atomic batch, so it has to stay small enough for D1. */
export const MAX_RESTORE_ROWS = 20_000;

/** Bound values per statement stay under D1's limit of 100. */
const PARAM_BUDGET = 90;

/** Tables in the order their foreign keys need; `owned` tables carry a `user_id` that is rewritten to the target user. */
const TABLES = [
  { key: 'currencies', table: schema.userCurrencies },
  { key: 'categories', table: schema.categories },
  { key: 'payees', table: schema.payees },
  { key: 'payeeAliases', table: schema.payeeAliases },
  { key: 'tags', table: schema.tags },
  { key: 'accounts', table: schema.accounts },
  { key: 'balances', table: schema.balances },
  { key: 'transactions', table: schema.transactions },
  { key: 'transactionTags', table: schema.transactionTags },
  { key: 'transactionSplits', table: schema.transactionSplits },
  { key: 'budgetLines', table: schema.budgetLines },
  { key: 'budgetLineCategories', table: schema.budgetLineCategories },
  { key: 'budgetAssignments', table: schema.budgetAssignments },
  { key: 'goals', table: schema.goals },
  { key: 'goalAccounts', table: schema.goalAccounts },
  { key: 'recurringPayments', table: schema.recurringPayments },
  { key: 'importBatches', table: schema.importBatches },
  { key: 'importBatchTransactions', table: schema.importBatchTransactions },
] as const;

export class InvalidBackupError extends Error {}

type Row = Record<string, unknown>;

/** A backup row as insertable values: known columns only, dates revived, the owner replaced. */
function reviveRow(table: SQLiteTable, row: Row, userId: string): Row {
  const values: Row = {};
  for (const [key, column] of Object.entries(getTableColumns(table as Table))) {
    if (key === 'userId') values[key] = userId;
    else if (key in row && row[key] !== undefined) {
      const value = row[key];
      if (column.columnType === 'SQLiteTimestamp' && value !== null) {
        const date = new Date(value as string);
        if (Number.isNaN(date.getTime())) throw new InvalidBackupError(`invalid date in ${key}`);
        values[key] = date;
      } else values[key] = value;
    }
  }
  return values;
}

/** Parents before children, so a self-referencing foreign key is satisfied row by row. */
function parentsFirst(rows: Row[]): Row[] {
  const byId = new Map(rows.map((row) => [row.id as string, row]));
  const done = new Set<string>();
  const ordered: Row[] = [];
  const visit = (row: Row, trail: Set<string>) => {
    const id = row.id as string;
    if (done.has(id) || trail.has(id)) return;
    trail.add(id);
    const parent = typeof row.parentId === 'string' ? byId.get(row.parentId) : undefined;
    if (parent) visit(parent, trail);
    done.add(id);
    ordered.push(row);
  };
  for (const row of rows) visit(row, new Set());
  return ordered;
}

/**
 * The statements that put a backup into an account that has nothing yet: they first clear what a new account is
 * seeded with (default categories, settings, currencies), then insert every table. One atomic batch, so a bad
 * backup leaves the account exactly as it was.
 */
export function restoreStatements(db: Db, userId: string, backup: unknown) {
  const file = backup as { format?: unknown; version?: unknown; data?: Record<string, unknown> };
  if (file?.format !== BACKUP_FORMAT) throw new InvalidBackupError('not a money-tracker backup');
  if (file.version !== BACKUP_VERSION)
    throw new InvalidBackupError(`unsupported backup version ${String(file.version)}`);
  const data = file.data;
  if (!data || typeof data !== 'object') throw new InvalidBackupError('missing data');

  const listOf = (key: string): Row[] => {
    const value = data[key];
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((row) => typeof row !== 'object' || row === null)) {
      throw new InvalidBackupError(`${key} must be a list of rows`);
    }
    return value as Row[];
  };
  const lists = TABLES.map((entry) => ({ ...entry, rows: listOf(entry.key) }));
  const settings = data.settings;
  if (lists.reduce((sum, l) => sum + l.rows.length, 0) > MAX_RESTORE_ROWS) {
    throw new InvalidBackupError(`more than ${MAX_RESTORE_ROWS} rows`);
  }

  const statements = [
    db.delete(schema.categories).where(eq(schema.categories.userId, userId)),
    db.delete(schema.userCurrencies).where(eq(schema.userCurrencies.userId, userId)),
    db.delete(schema.userSettings).where(eq(schema.userSettings.userId, userId)),
  ];
  const inserts = [];
  if (settings && typeof settings === 'object') {
    // Settings come first: they name the base currency the rest was valued in.
    inserts.push(
      db.insert(schema.userSettings).values(reviveRow(schema.userSettings, settings as Row, userId) as never),
    );
  }
  for (const { key, table, rows } of lists) {
    const ordered = key === 'categories' ? parentsFirst(rows) : rows;
    const perStatement = Math.max(1, Math.floor(PARAM_BUDGET / Object.keys(getTableColumns(table as Table)).length));
    for (let i = 0; i < ordered.length; i += perStatement) {
      const chunk = ordered.slice(i, i + perStatement).map((row) => reviveRow(table, row, userId));
      inserts.push(db.insert(table).values(chunk as never));
    }
  }
  return [...statements, ...inserts] as [(typeof statements)[number], ...(typeof statements)[number][]];
}
