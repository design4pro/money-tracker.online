import Big from 'big.js';

import { categoryPath, parseCsv, unguardCell, type CategoryNode } from '@mt/shared';

import { isoDateTime, moneyString } from './validation';

/** Rows per request: each becomes one ledger write, so a request stays well inside the Worker's time. */
export const MAX_IMPORT_ROWS = 500;

export interface ImportContext {
  accounts: { id: string; name: string; currencyCode: string }[];
  categories: (CategoryNode & { name: string })[];
}

export interface ImportRow {
  /** Spreadsheet row number: the header is row 1. */
  row: number;
  accountId: string;
  currencyCode: string;
  categoryId: string | null;
  type: 'income' | 'expense';
  amount: string;
  time: Date;
  note: string | null;
}

export interface ImportProblem {
  row: number;
  message: string;
}

const REQUIRED = ['date', 'account', 'type', 'amount'] as const;
const lower = (text: string) => text.trim().toLowerCase();

/** `date` is a day (kept at noon UTC like the forms do) or a full ISO timestamp. */
function parseTime(text: string): Date | null {
  const value = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T12:00:00.000Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
  }
  const parsed = isoDateTime.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Matches a name case-insensitively; a name that fits more than one entry is refused rather than guessed. */
function pick<T extends { id: string }>(candidates: T[], what: string, text: string): T | string {
  if (candidates.length === 1) return candidates[0]!;
  return candidates.length === 0
    ? `unknown ${what} "${text}"`
    : `${what} "${text}" matches more than one; use its full name`;
}

/**
 * Turns the text of a CSV file into rows ready to record, or a list of what is wrong with it. Columns are found by
 * their header (case-insensitive, any order); unknown columns are ignored. Nothing is recorded here, so the same
 * function serves the preview and the import.
 */
export function readTransactionCsv(
  csv: string,
  ctx: ImportContext,
): { rows: ImportRow[]; problems: ImportProblem[]; truncated: boolean } {
  let table: string[][];
  try {
    table = parseCsv(csv);
  } catch (error) {
    return { rows: [], problems: [{ row: 1, message: (error as Error).message }], truncated: false };
  }
  const [header, ...body] = table;
  const columns = new Map((header ?? []).map((name, index) => [lower(name), index]));
  const missing = REQUIRED.filter((name) => !columns.has(name));
  if (missing.length > 0) {
    return {
      rows: [],
      problems: [{ row: 1, message: `missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}` }],
      truncated: false,
    };
  }
  if (body.length > MAX_IMPORT_ROWS) {
    return {
      rows: [],
      problems: [{ row: 1, message: `at most ${MAX_IMPORT_ROWS} rows per file; split the file` }],
      truncated: true,
    };
  }

  const cell = (fields: string[], name: string) => unguardCell(fields[columns.get(name) ?? -1] ?? '').trim();
  const paths = ctx.categories.map((c) => ({
    id: c.id,
    name: lower(c.name),
    path: lower(categoryPath(c.id, ctx.categories)),
  }));
  const rows: ImportRow[] = [];
  const problems: ImportProblem[] = [];

  body.forEach((fields, index) => {
    const row = index + 2;
    const fail = (message: string) => problems.push({ row, message });

    const time = parseTime(cell(fields, 'date'));
    if (!time) return fail(`date "${cell(fields, 'date')}" is not YYYY-MM-DD or an ISO timestamp`);

    const type = lower(cell(fields, 'type'));
    if (type !== 'income' && type !== 'expense')
      return fail(`type "${cell(fields, 'type')}" must be income or expense`);

    const amountText = cell(fields, 'amount');
    if (!moneyString.safeParse(amountText).success || !new Big(amountText).gt(0)) {
      return fail(`amount "${amountText}" must be a positive decimal with a dot`);
    }

    const accountText = cell(fields, 'account');
    const account = pick(
      ctx.accounts.filter((a) => lower(a.name) === lower(accountText)),
      'account',
      accountText,
    );
    if (typeof account === 'string') return fail(account);

    const currency = cell(fields, 'currency');
    if (currency && currency.toUpperCase() !== account.currencyCode) {
      return fail(`currency ${currency} differs from the currency of ${account.name} (${account.currencyCode})`);
    }

    let categoryId: string | null = null;
    const categoryText = cell(fields, 'category');
    if (categoryText) {
      const exact = paths.filter((c) => c.path === lower(categoryText));
      const category = pick(
        exact.length > 0 ? exact : paths.filter((c) => c.name === lower(categoryText)),
        'category',
        categoryText,
      );
      if (typeof category === 'string') return fail(category);
      categoryId = category.id;
    }

    rows.push({
      row,
      accountId: account.id,
      currencyCode: account.currencyCode,
      categoryId,
      type,
      amount: new Big(amountText).toFixed(),
      time,
      note: cell(fields, 'note') || null,
    });
  });
  return { rows, problems, truncated: false };
}
