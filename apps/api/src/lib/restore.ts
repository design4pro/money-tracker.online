import { eq, getTableColumns, type Table } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';

import { schema } from '@mt/db';
import { abortUnless, whenLedgerEmpty } from '@mt/ledger';
import { AUTOMATION_REF_TYPES, automationActionsSchema, automationConditionsSchema } from '@mt/shared';
import { cleanPreferences } from '@mt/shared/preferences';

import { nameKey } from './csv-import';
import { getDb } from './db';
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
  { key: 'payeeIgnoredNames', table: schema.payeeIgnoredNames },
  { key: 'tags', table: schema.tags },
  { key: 'categoryTags', table: schema.categoryTags },
  { key: 'accounts', table: schema.accounts },
  { key: 'balances', table: schema.balances },
  { key: 'transactions', table: schema.transactions },
  { key: 'transactionTags', table: schema.transactionTags },
  { key: 'transactionSplits', table: schema.transactionSplits },
  { key: 'transferSuggestionDismissals', table: schema.transferSuggestionDismissals },
  { key: 'refundLinks', table: schema.refundLinks },
  { key: 'transactionGroups', table: schema.transactionGroups },
  { key: 'transactionGroupItems', table: schema.transactionGroupItems },
  { key: 'trackers', table: schema.trackers },
  { key: 'trackerCategories', table: schema.trackerCategories },
  { key: 'trackerTransactions', table: schema.trackerTransactions },
  { key: 'transactionTemplates', table: schema.transactionTemplates },
  { key: 'transactionTemplateTags', table: schema.transactionTemplateTags },
  // Automations name their categories, tags, payees and accounts by id in JSON, so no foreign key orders them.
  { key: 'transactionAutomations', table: schema.transactionAutomations },
  { key: 'budgetLineGroups', table: schema.budgetLineGroups },
  { key: 'budgetLines', table: schema.budgetLines },
  { key: 'budgetLineCategories', table: schema.budgetLineCategories },
  { key: 'budgetAssignments', table: schema.budgetAssignments },
  { key: 'budgetMonthNotes', table: schema.budgetMonthNotes },
  { key: 'budgetLineNotes', table: schema.budgetLineNotes },
  { key: 'goals', table: schema.goals },
  { key: 'goalAccounts', table: schema.goalAccounts },
  { key: 'recurringPayments', table: schema.recurringPayments },
  { key: 'recurringCandidateResolutions', table: schema.recurringCandidateResolutions },
  { key: 'importBatches', table: schema.importBatches },
  { key: 'importBatchTransactions', table: schema.importBatchTransactions },
] as const;

export class InvalidBackupError extends Error {}

type Row = Record<string, unknown>;

/** A backup row as insertable values: known columns only, dates revived; the owner is set when it is written. */
function reviveRow(table: SQLiteTable, row: Row): Row {
  const values: Row = {};
  for (const [key, column] of Object.entries(getTableColumns(table as Table))) {
    if (key === 'userId') continue;
    if (key in row && row[key] !== undefined) {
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

/** A validated backup: rows per table in insertion order, ready to be sent to the ledger. */
export interface ParsedBackup {
  settings: Row | null;
  tables: { key: (typeof TABLES)[number]['key']; rows: Row[] }[];
}

/**
 * The settings row of a backup. Its preferences are an object in the file and text in the column; they are cleaned
 * rather than checked, so a bad value never rejects the backup (ADR-0005). A file without the key gets the default.
 */
function reviveSettings(settings: unknown): Row | null {
  if (!settings || typeof settings !== 'object') return null;
  const row = reviveRow(schema.userSettings, settings as Row);
  if ('preferences' in settings) row.preferences = JSON.stringify(cleanPreferences(settings.preferences));
  return row;
}

/**
 * Clears the occurrence marks that point at a recurring payment the backup does not have: such a transaction is kept
 * as an ordinary one, as when its recurring payment is deleted.
 */
function clearUnknownMarks(tables: ParsedBackup['tables']): ParsedBackup['tables'] {
  const rowsOf = (key: (typeof TABLES)[number]['key']) => tables.find((table) => table.key === key)!.rows;
  const rules = new Set(rowsOf('recurringPayments').map((row) => row.id));
  const transactions = rowsOf('transactions').map((row) =>
    row.recurringId == null || rules.has(row.recurringId) ? row : { ...row, recurringId: null, occurrenceDate: null },
  );
  return tables.map((table) => (table.key === 'transactions' ? { ...table, rows: transactions } : table));
}

/** The compared form of an ignored name is derived from the name again, so the two always agree. */
function keyIgnoredNames(tables: ParsedBackup['tables']): ParsedBackup['tables'] {
  return tables.map((table) =>
    table.key === 'payeeIgnoredNames'
      ? {
          ...table,
          rows: table.rows.map((row) =>
            typeof row.name === 'string' ? { ...row, normalizedName: nameKey(row.name) } : row,
          ),
        }
      : table,
  );
}

/** Drops group items whose transaction or group the backup does not have, so a restore never trips a foreign key. */
function dropOrphanGroupItems(tables: ParsedBackup['tables']): ParsedBackup['tables'] {
  const rowsOf = (key: (typeof TABLES)[number]['key']) => tables.find((table) => table.key === key)!.rows;
  const transactions = new Set(rowsOf('transactions').map((row) => row.id));
  const groups = new Set(rowsOf('transactionGroups').map((row) => row.id));
  const items = rowsOf('transactionGroupItems').filter(
    (row) => transactions.has(row.transactionId) && groups.has(row.groupId),
  );
  return tables.map((table) => (table.key === 'transactionGroupItems' ? { ...table, rows: items } : table));
}

type DismissalRow = typeof schema.transferSuggestionDismissals.$inferSelect;
type RefundLinkRow = typeof schema.refundLinks.$inferSelect;

/** The tables whose rows join two transactions, with the columns that name them. */
const TRANSACTION_PAIRS: Partial<Record<(typeof TABLES)[number]['key'], readonly string[]>> = {
  transferSuggestionDismissals: ['expenseId', 'incomeId'] satisfies (keyof DismissalRow)[],
  refundLinks: ['originalId', 'refundId'] satisfies (keyof RefundLinkRow)[],
};

/** Drops dismissed transfer pairs and refund links when the backup does not have both of their transactions. */
function dropOrphanPairs(tables: ParsedBackup['tables']): ParsedBackup['tables'] {
  const transactions = new Set(tables.find((table) => table.key === 'transactions')!.rows.map((row) => row.id));
  return tables.map((table) => {
    const columns = TRANSACTION_PAIRS[table.key];
    return columns
      ? { ...table, rows: table.rows.filter((row) => columns.every((column) => transactions.has(row[column]))) }
      : table;
  });
}

/**
 * Drops category tags, tracker categories and tracker links whose category, tag, tracker or transaction the backup does
 * not have.
 */
function dropOrphanLinks(tables: ParsedBackup['tables']): ParsedBackup['tables'] {
  const rowsOf = (key: (typeof TABLES)[number]['key']) => tables.find((table) => table.key === key)!.rows;
  const idsOf = (key: (typeof TABLES)[number]['key']) => new Set(rowsOf(key).map((row) => row.id));
  const trackers = idsOf('trackers');
  const categories = idsOf('categories');
  const transactions = idsOf('transactions');
  const tags = idsOf('tags');
  const kept = {
    categoryTags: rowsOf('categoryTags').filter((row) => categories.has(row.categoryId) && tags.has(row.tagId)),
    trackerCategories: rowsOf('trackerCategories').filter(
      (row) => trackers.has(row.trackerId) && categories.has(row.categoryId),
    ),
    trackerTransactions: rowsOf('trackerTransactions').filter(
      (row) => trackers.has(row.trackerId) && transactions.has(row.transactionId),
    ),
  };
  return tables.map((table) =>
    table.key === 'categoryTags' || table.key === 'trackerCategories' || table.key === 'trackerTransactions'
      ? { ...table, rows: kept[table.key] }
      : table,
  );
}

const pausedReasonSchema = z.strictObject({
  kind: z.literal('missing_reference'),
  refType: z.enum(AUTOMATION_REF_TYPES),
  refId: z.string().min(1),
  label: z.string(),
  at: z.string(),
});

/** True when the column holds JSON text that the schema accepts. */
function holds(schema: z.ZodType, text: unknown): boolean {
  if (typeof text !== 'string') return false;
  try {
    return schema.safeParse(JSON.parse(text)).success;
  } catch {
    return false;
  }
}

/**
 * Automations are read back without being checked again, so a restore drops the ones whose conditions or actions
 * are not valid and clears a pause reason that is not, rather than rejecting the backup (as ADR-0005 does for
 * preferences).
 */
function cleanAutomations(tables: ParsedBackup['tables']): ParsedBackup['tables'] {
  return tables.map((table) =>
    table.key === 'transactionAutomations'
      ? {
          ...table,
          rows: table.rows
            .filter(
              (row) => holds(automationConditionsSchema, row.conditions) && holds(automationActionsSchema, row.actions),
            )
            .map((row) =>
              row.pausedReason == null || holds(pausedReasonSchema, row.pausedReason)
                ? row
                : { ...row, pausedReason: null },
            ),
        }
      : table,
  );
}

/** Checks the shape of a backup file and revives its rows. Pure: it reads nothing and writes nothing. */
export function parseBackup(backup: unknown): ParsedBackup {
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
  if (lists.reduce((sum, l) => sum + l.rows.length, 0) > MAX_RESTORE_ROWS) {
    throw new InvalidBackupError(`more than ${MAX_RESTORE_ROWS} rows`);
  }
  return {
    settings: reviveSettings(data.settings),
    tables: keyIgnoredNames(
      dropOrphanPairs(
        dropOrphanLinks(
          cleanAutomations(
            dropOrphanGroupItems(
              clearUnknownMarks(
                lists.map(({ key, table, rows }) => ({
                  key,
                  rows: (key === 'categories' ? parentsFirst(rows) : rows).map((row) => reviveRow(table, row)),
                })),
              ),
            ),
          ),
        ),
      ),
    ),
  };
}

/**
 * The statements that put a backup into an account that has nothing yet: a guard that the user still has no
 * accounts and no transactions, then they clear what a new account is seeded with (default categories, settings,
 * currencies) and what an account without a ledger can hold besides (the answers to suggested recurring payments and
 * the ignored payee names), and insert every table. Run as one atomic batch, so a bad backup leaves the account exactly
 * as it was.
 */
export function restoreStatements(d1: D1Database, userId: string, backup: ParsedBackup): D1PreparedStatement[] {
  const db = getDb(d1);
  const prepare = (query: { toSQL(): { sql: string; params: unknown[] } }) => {
    const { sql, params } = query.toSQL();
    return d1.prepare(sql).bind(...params);
  };
  const owned = (table: SQLiteTable, row: Row): Row =>
    'userId' in getTableColumns(table as Table) ? { ...row, userId } : row;

  const statements = [
    abortUnless(d1, whenLedgerEmpty(userId)),
    prepare(db.delete(schema.categories).where(eq(schema.categories.userId, userId))),
    prepare(db.delete(schema.userCurrencies).where(eq(schema.userCurrencies.userId, userId))),
    prepare(db.delete(schema.userSettings).where(eq(schema.userSettings.userId, userId))),
    prepare(
      db.delete(schema.recurringCandidateResolutions).where(eq(schema.recurringCandidateResolutions.userId, userId)),
    ),
    prepare(db.delete(schema.payeeIgnoredNames).where(eq(schema.payeeIgnoredNames.userId, userId))),
  ];
  // Settings come first: they name the base currency the rest was valued in.
  if (backup.settings) {
    statements.push(
      prepare(db.insert(schema.userSettings).values(owned(schema.userSettings, backup.settings) as never)),
    );
  }
  for (const { key, rows } of backup.tables) {
    const table = TABLES.find((entry) => entry.key === key)!.table;
    const perStatement = Math.max(1, Math.floor(PARAM_BUDGET / Object.keys(getTableColumns(table as Table)).length));
    for (let i = 0; i < rows.length; i += perStatement) {
      const chunk = rows.slice(i, i + perStatement).map((row) => owned(table, row));
      statements.push(prepare(db.insert(table).values(chunk as never)));
    }
  }
  return statements;
}
