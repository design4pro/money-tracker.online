/**
 * A cell a spreadsheet would read as a formula, optionally behind apostrophes. Counting the apostrophes keeps
 * `guardCell` and `unguardCell` exact inverses: text that already looks guarded is guarded once more.
 */
const FORMULA_START = /^'*[=+\-@\t\r]/;

/**
 * Parses RFC 4180 CSV: quoted fields may hold commas, quotes (doubled) and line breaks; rows end with LF or CRLF.
 * A leading byte order mark is dropped and rows that are completely empty are skipped.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let started = false;
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const endField = () => {
    row.push(field);
    field = '';
    started = false;
  };
  const endRow = () => {
    endField();
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && !started) {
      quoted = true;
      started = true;
    } else if (ch === ',') endField();
    else if (ch === '\n') endRow();
    else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      endRow();
    } else {
      field += ch;
      started = true;
    }
  }
  if (quoted) throw new Error('unterminated quoted field');
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

/**
 * Text that starts like a formula gets a leading apostrophe, so opening an export in a spreadsheet cannot run it.
 * Numbers are not text and are passed through `toCsv` as they are.
 */
export function guardCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Undoes `guardCell`: drops the apostrophe only where `guardCell` would have added it. */
export function unguardCell(value: string): string {
  return value.startsWith("'") && FORMULA_START.test(value.slice(1)) ? value.slice(1) : value;
}

/** RFC 4180 text of the rows, CRLF separated, quoting only the fields that need it. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  const cell = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + (rows.length ? '\r\n' : '');
}
