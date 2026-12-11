import Big from 'big.js';

import { MAX_IMPORT_ROWS } from '@mt/ledger';
import {
  categoryPath,
  CSV_IMPORT_FIELDS,
  CSV_REQUIRED_FIELDS,
  parseCsv,
  unguardCell,
  type CategoryNode,
  type CsvColumnMapping,
  type CsvImportField,
} from '@mt/shared';

import { isoDateTime, moneyString } from './validation';

/** Rows per request: they are written as one atomic batch, so a file has to stay small enough for D1. */
export { MAX_IMPORT_ROWS };

export interface ImportContext {
  accounts: { id: string; name: string; currencyCode: string }[];
  categories: (CategoryNode & { name: string })[];
  /** Every name and alias that stands for a payee; of two that match the same text, the earlier one wins. */
  payees: { id: string; spelling: string }[];
  /** Names that are never turned into a new payee. */
  ignoredPayeeNames: string[];
  tags: { id: string; name: string }[];
}

export interface ImportRow {
  /** Spreadsheet row number: the header is row 1. */
  row: number;
  accountId: string;
  currencyCode: string;
  categoryId: string | null;
  /** An existing payee, or null; `newPayee` is the name of one to create instead. */
  payeeId: string | null;
  newPayee: string | null;
  tagIds: string[];
  /** Names of tags that do not exist yet. */
  newTags: string[];
  type: 'income' | 'expense';
  amount: string;
  time: Date;
  note: string | null;
}

export interface ImportProblem {
  row: number;
  message: string;
}

/** The form in which names are compared: without surrounding spaces and regardless of case. */
export const nameKey = (text: string) => text.trim().toLowerCase();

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

/** Splits a tags cell on ";" (the separator of the export), dropping blanks and repeats. */
function splitTags(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(';')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '' && !seen.has(nameKey(tag)) && seen.add(nameKey(tag)));
}

export interface CsvReading {
  rows: ImportRow[];
  problems: ImportProblem[];
  truncated: boolean;
  /** How many different payee names of the file are left out because they are on the ignored list. */
  ignoredPayees: number;
  /** The header row of the file. */
  headers: string[];
  /** Field to the header it is read from. */
  mapping: CsvColumnMapping;
}

/**
 * Turns the text of a CSV file into rows ready to record, or a list of what is wrong with it. Each field is read
 * from the column `mapping` names for it, or else from the column whose header is the field's name (case-insensitive,
 * any order); unknown columns are ignored. Nothing is recorded here, so the same function serves the preview and the
 * import.
 */
export function readTransactionCsv(csv: string, ctx: ImportContext, requested: CsvColumnMapping = {}): CsvReading {
  const refuse = (problem: ImportProblem, headers: string[] = [], mapping: CsvColumnMapping = {}): CsvReading => ({
    rows: [],
    problems: [problem],
    truncated: false,
    ignoredPayees: 0,
    headers,
    mapping,
  });
  let table: string[][];
  try {
    table = parseCsv(csv);
  } catch (error) {
    return refuse({ row: 1, message: (error as Error).message });
  }
  const [header = [], ...body] = table;
  // The first column of a header wins when a name repeats.
  const byName = new Map<string, number>();
  header.forEach((name, index) => {
    if (!byName.has(name)) byName.set(name, index);
  });
  const byLowerName = new Map<string, number>();
  header.forEach((name, index) => {
    if (!byLowerName.has(nameKey(name))) byLowerName.set(nameKey(name), index);
  });

  const columns = new Map<CsvImportField, number>();
  const mapping: CsvColumnMapping = {};
  for (const field of CSV_IMPORT_FIELDS) {
    const asked = requested[field];
    const index = asked === undefined ? byLowerName.get(field) : byName.get(asked);
    if (index === undefined) continue;
    columns.set(field, index);
    mapping[field] = header[index]!;
  }
  const unknown = CSV_IMPORT_FIELDS.filter((field) => requested[field] !== undefined && !columns.has(field));
  if (unknown.length > 0) {
    return refuse({ row: 1, message: `no column for: ${unknown.join(', ')}` }, header, mapping);
  }
  const missing = CSV_REQUIRED_FIELDS.filter((field) => !columns.has(field));
  if (missing.length > 0) {
    return refuse(
      { row: 1, message: `missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}` },
      header,
      mapping,
    );
  }
  if (body.length > MAX_IMPORT_ROWS) {
    return {
      ...refuse({ row: 1, message: `at most ${MAX_IMPORT_ROWS} rows per file; split the file` }, header, mapping),
      truncated: true,
    };
  }

  const cell = (fields: string[], name: CsvImportField) => unguardCell(fields[columns.get(name) ?? -1] ?? '').trim();
  const paths = ctx.categories.map((c) => ({
    id: c.id,
    name: nameKey(c.name),
    path: nameKey(categoryPath(c.id, ctx.categories)),
  }));
  // Reversed, because a Map keeps the last entry of a key.
  const payeesByName = new Map([...ctx.payees].reverse().map((p) => [nameKey(p.spelling), p.id]));
  const ignored = new Set(ctx.ignoredPayeeNames.map(nameKey));
  const leftOut = new Set<string>();
  const tagsByName = new Map(ctx.tags.map((t) => [nameKey(t.name), t.id]));
  const rows: ImportRow[] = [];
  const problems: ImportProblem[] = [];

  body.forEach((fields, index) => {
    const row = index + 2;
    const fail = (message: string) => problems.push({ row, message });

    const time = parseTime(cell(fields, 'date'));
    if (!time) return fail(`date "${cell(fields, 'date')}" is not YYYY-MM-DD or an ISO timestamp`);

    const type = nameKey(cell(fields, 'type'));
    if (type !== 'income' && type !== 'expense')
      return fail(`type "${cell(fields, 'type')}" must be income or expense`);

    const amountText = cell(fields, 'amount');
    if (!moneyString.safeParse(amountText).success || !new Big(amountText).gt(0)) {
      return fail(`amount "${amountText}" must be a positive decimal with a dot`);
    }

    const accountText = cell(fields, 'account');
    const account = pick(
      ctx.accounts.filter((a) => nameKey(a.name) === nameKey(accountText)),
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
      const exact = paths.filter((c) => c.path === nameKey(categoryText));
      const category = pick(
        exact.length > 0 ? exact : paths.filter((c) => c.name === nameKey(categoryText)),
        'category',
        categoryText,
      );
      if (typeof category === 'string') return fail(category);
      categoryId = category.id;
    }

    const payeeText = cell(fields, 'payee');
    const payeeKey = nameKey(payeeText);
    const payeeId = payeesByName.get(payeeKey) ?? null;
    let newPayee = payeeText && !payeeId ? payeeText : null;
    if (newPayee && ignored.has(payeeKey)) {
      leftOut.add(payeeKey);
      newPayee = null;
    }
    const tagIds: string[] = [];
    const newTags: string[] = [];
    for (const tag of splitTags(cell(fields, 'tags'))) {
      const known = tagsByName.get(nameKey(tag));
      if (known) tagIds.push(known);
      else newTags.push(tag);
    }

    rows.push({
      row,
      accountId: account.id,
      currencyCode: account.currencyCode,
      categoryId,
      payeeId,
      newPayee,
      tagIds,
      newTags,
      type,
      amount: new Big(amountText).toFixed(),
      time,
      note: cell(fields, 'note') || null,
    });
  });
  return { rows, problems, truncated: false, ignoredPayees: leftOut.size, headers: header, mapping };
}
