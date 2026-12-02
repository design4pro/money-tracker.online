import { describe, expect, it } from 'vitest';

import { guardCell, parseCsv, toCsv, unguardCell } from '../src';

describe('parseCsv', () => {
  it('reads plain rows with LF, CRLF and CR endings', () => {
    expect(parseCsv('a,b\n1,2\r\n3,4\r5,6')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
      ['5', '6'],
    ]);
  });

  it('reads quoted fields with commas, doubled quotes and line breaks', () => {
    expect(parseCsv('a,"b, ""c""","line\none"\n')).toEqual([['a', 'b, "c"', 'line\none']]);
  });

  it('keeps empty fields, skips empty rows and drops a byte order mark', () => {
    expect(parseCsv('﻿a,,c\n\n,,\n')).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ]);
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('x\n\n\ny')).toEqual([['x'], ['y']]);
  });

  it('treats a quote in the middle of an unquoted field as text', () => {
    expect(parseCsv('5" pipe,b')).toEqual([['5" pipe', 'b']]);
  });

  it('refuses an unterminated quote', () => {
    expect(() => parseCsv('a,"b')).toThrow('unterminated');
  });
});

describe('toCsv', () => {
  it('quotes only what needs it and ends every row with CRLF', () => {
    expect(
      toCsv([
        ['a', 'b,c', 'say "hi"', 'two\nlines'],
        ['1', '', '', ''],
      ]),
    ).toBe('a,"b,c","say ""hi""","two\nlines"\r\n1,,,\r\n');
    expect(toCsv([])).toBe('');
  });

  it('round-trips through parseCsv', () => {
    const rows = [
      ['date', 'note'],
      ['2026-01-01', 'a, "b"\r\nc'],
      ['', ''],
    ];
    expect(parseCsv(toCsv(rows))).toEqual([rows[0], rows[1], ['', '']]);
  });
});

describe('guardCell', () => {
  it.each(['=1+1', '+5', '-5', '@SUM(A1)', '\tx'])('guards %j and gets it back', (value) => {
    expect(guardCell(value)).toBe(`'${value}`);
    expect(unguardCell(guardCell(value))).toBe(value);
  });

  it('leaves normal text alone, including an apostrophe that guards nothing', () => {
    expect(guardCell('Lunch')).toBe('Lunch');
    expect(unguardCell("it's")).toBe("it's");
    expect(unguardCell("'quoted'")).toBe("'quoted'");
    expect(guardCell("'=x")).toBe("''=x");
    for (const value of ["'=x", "''-1", "'", '=', "a'=", "'a"]) expect(unguardCell(guardCell(value))).toBe(value);
  });
});
