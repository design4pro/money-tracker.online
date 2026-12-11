import { describe, expect, it } from 'vitest';

import {
  detectRecurringCandidates,
  matchesRecurringName,
  normalizeNote,
  occurrenceAt,
  type CandidateRow,
  type Recurrence,
} from '../src';

const options = { today: '2026-12-10', currencyDecimals: { PLN: 2, USD: 2, JPY: 0, KWD: 3 } };
const detect = (rows: CandidateRow[]) => detectRecurringCandidates(rows, options);

let nextId = 0;
const row = (date: string, over: Partial<CandidateRow> = {}): CandidateRow => ({
  id: `t${String((nextId += 1)).padStart(5, '0')}`,
  date,
  amount: '49.00',
  currencyCode: 'PLN',
  accountId: 'acc-1',
  type: 'expense',
  note: 'Netflix',
  categoryId: null,
  ...over,
});

/** `count` days that are `gap` days apart. */
const every = (gap: number, count: number, startDate = '2026-01-05') =>
  Array.from({ length: count }, (_, i) => occurrenceAt({ startDate, unit: 'day', interval: gap }, i));
/** `count` days on the start date's day of the month, `months` apart. */
const monthly = (count: number, startDate = '2026-01-10', months = 1) =>
  Array.from({ length: count }, (_, i) => occurrenceAt({ startDate, unit: 'month', interval: months }, i));
/** Days separated by the given gaps. */
const withGaps = (...gaps: number[]) =>
  gaps.reduce((days, gap) => [...days, every(gap, 2, days.at(-1))[1]!], ['2026-01-05']);
const rows = (days: string[], over: Partial<CandidateRow> = {}) => days.map((day) => row(day, over));
const amounts = (...values: string[]) => monthly(values.length).map((day, i) => row(day, { amount: values[i]! }));

// Cases restate MoneyMatter's `detect-candidates-utils.unit.ts` (AGPL-3.0, see NOTICE.md).
describe('normalizeNote', () => {
  it.each([
    ['  NETFLIX  ', 'netflix'],
    ['Payment 123456789', 'payment'],
    ['HBO Max 2024', 'hbo max 2024'],
    ['Netflix 15/01/2025', 'netflix'],
    ['Spotify 2025-01-15', 'spotify'],
    ['Payment 01.12.2024', 'payment'],
    ['NETFLIX.COM/PAYMENT#123', 'netflixcompayment123'],
    ['spotify   premium   plan', 'spotify premium plan'],
    ['', ''],
    ['***---###', ''],
    ['PAYMENT 12345678 ON 15/01/2025 @STORE', 'payment on store'],
    // Letters outside a-z are alphanumerics too.
    ['Żabka Łódź!', 'żabka łódź'],
  ])('turns %j into %j', (note, expected) => {
    expect(normalizeNote(note)).toBe(expected);
  });
});

describe('detectRecurringCandidates: grouping', () => {
  it('needs at least 3 transactions with the same note', () => {
    expect(detect(rows(monthly(2)))).toEqual([]);
    expect(detect(rows(monthly(3)))).toHaveLength(1);
  });

  it('groups notes that differ only in references, dates and case', () => {
    const notes = ['NETFLIX 12345678', 'Netflix 2026-02-10', 'netflix.'];
    expect(detect(monthly(3).map((day, i) => row(day, { note: notes[i]! })))).toHaveLength(1);
  });

  it('ignores rows whose normalised note is empty', () => {
    expect(detect(rows(monthly(4), { note: '***' }))).toEqual([]);
  });

  it.each<[string, Partial<CandidateRow>]>([
    ['account', { accountId: 'acc-2' }],
    ['currency', { currencyCode: 'USD' }],
    ['type', { type: 'income' }],
  ])('keeps the same note apart by %s', (_, other) => {
    const found = detect([...rows(monthly(3)), ...rows(monthly(3), other)]);
    expect(found).toHaveLength(2);
    expect(new Set(found.map((c) => c.signature)).size).toBe(2);
  });

  it('ignores rows dated after today', () => {
    expect(detect(rows(['2026-10-10', '2026-11-10', '2026-12-10']))).toHaveLength(1);
    expect(detect(rows(['2026-10-11', '2026-11-11', '2026-12-11']))).toEqual([]);
  });
});

describe('detectRecurringCandidates: amount spread', () => {
  it('keeps every row of a group whose amounts vary by up to 0.20', () => {
    // Mean 100, standard deviation 20: exactly at the limit.
    expect(detect(amounts('80', '120', '80', '120'))[0]).toMatchObject({ occurrenceCount: 4, amount: '100' });
  });

  it('uses the largest bucket of similar amounts after a price change', () => {
    expect(detect(amounts('10', '10', '10', '20', '20.50', '20', '21'))[0]).toMatchObject({
      occurrenceCount: 4,
      amount: '20.38',
    });
  });

  it('groups amounts within 10% of a bucket and separates the others', () => {
    expect(detect(amounts('1000', '1050', '1020', '5000', '9000'))[0]).toMatchObject({ occurrenceCount: 3 });
    expect(detect(amounts('1000', '1000', '1150', '5000', '9000'))).toEqual([]);
  });

  it('finds nothing when no bucket holds 3 rows', () => {
    expect(detect(amounts('10', '10', '20', '20', '40', '40'))).toEqual([]);
  });
});

describe('detectRecurringCandidates: interval spread and confidence', () => {
  it('finds nothing when the gaps vary by more than 0.50', () => {
    // Gaps 10 and 40: coefficient of variation 0.6.
    expect(detect(rows(withGaps(10, 40)))).toEqual([]);
  });

  it.each<[string, string[], number, string]>([
    // 0.4 * 12/12 + 0.6 * 1 = 1
    ['12 regular payments', monthly(12, '2025-12-15'), 12, 'high'],
    // 0.4 * 6/12 + 0.6 * 1 = 0.8
    ['6 regular payments', every(30, 6), 6, 'high'],
    // 0.4 * 5/12 + 0.6 * 1 = 0.767
    ['5 regular payments', every(30, 5), 5, 'medium'],
    // gaps 16 and 44, CV 14/30: 0.4 * 3/12 + 0.6 * (1 - 0.4667) = 0.42
    ['3 irregular payments', withGaps(16, 44), 3, 'low'],
    // gaps 18 and 42, CV 0.4: 0.4 * 3/12 + 0.6 * 0.6 = 0.46
    ['3 uneven payments', withGaps(18, 42), 3, 'low'],
    // gaps 21 and 39, CV 0.3: 0.1 + 0.42 = 0.52
    ['3 slightly uneven payments', withGaps(21, 39), 3, 'medium'],
  ])('rates %s', (_, days, occurrenceCount, confidence) => {
    expect(detect(rows(days))[0]).toMatchObject({ occurrenceCount, confidence });
  });

  it('accepts gaps that vary by exactly 0.50', () => {
    expect(detect(rows(withGaps(15, 45)))).toHaveLength(1);
  });
});

describe('detectRecurringCandidates: cadence', () => {
  const cadence = (days: string[]) => {
    const [found] = detect(rows(days));
    return found && { unit: found.unit, interval: found.interval };
  };

  it.each([28, 30])('says every %i days, in any input order', (gap) => {
    expect(cadence(every(gap, 5).reverse())).toEqual({ unit: 'day', interval: gap });
  });

  it.each<[string, string[], Recurrence['unit'], number]>([
    ['day 10 of each month', monthly(11), 'month', 1],
    ['the end of each month', monthly(11, '2026-01-31'), 'month', 1],
    ['day 10 each quarter, 92 days apart', ['2025-05-10', '2025-08-10', '2025-11-10', '2026-02-10'], 'month', 3],
    ['day 10 every other month, 61 days apart', ['2026-04-10', '2026-06-10', '2026-08-10', '2026-10-10'], 'month', 3],
  ])('keeps a bill on %s on the calendar', (_, days, unit, interval) => {
    expect(cadence(days)).toEqual({ unit, interval });
  });

  it.each([
    [7, 1],
    [14, 2],
  ])('says %i days in weeks', (gap, weeks) => {
    expect(cadence(every(gap, 6))).toEqual({ unit: 'week', interval: weeks });
  });

  it.each<[string, string[]]>([
    ['there are fewer than three gaps', every(30, 3)],
    ['a payment is missed', every(30, 5).filter((_, i) => i !== 2)],
    ['one gap is a day off', withGaps(30, 30, 31)],
  ])('falls back to monthly when %s', (_, days) => {
    expect(cadence(days)).toEqual({ unit: 'month', interval: 1 });
  });

  it('does not use a fixed cadence shorter than a week', () => {
    expect(cadence(every(3, 6))).toEqual({ unit: 'week', interval: 1 });
  });

  it.each<[number, Recurrence['unit'], number]>([
    [7, 'week', 1],
    [10, 'week', 1],
    [11, 'week', 2],
    [14, 'week', 2],
    [21, 'week', 2],
    [22, 'month', 1],
    [30, 'month', 1],
    [50, 'month', 1],
    [51, 'month', 3],
    [90, 'month', 3],
    [120, 'month', 3],
    [121, 'month', 6],
    [180, 'month', 6],
  ])('maps a median gap of %i days to every %s x %i', (gap, unit, interval) => {
    // Two gaps are too few for a fixed-day cadence.
    expect(cadence(every(gap, 3, '2025-01-05'))).toEqual({ unit, interval });
  });

  it.each<[number, Recurrence['unit'], number]>([
    [270, 'month', 6],
    [271, 'year', 1],
    [365, 'year', 1],
  ])('maps a median gap of %i days within a longer history', (gap, unit, interval) => {
    const days = every(gap, 3);
    const long = detectRecurringCandidates(rows(days), { ...options, today: days[2]! });
    expect(long[0]).toMatchObject({ unit, interval });
  });
});

describe('detectRecurringCandidates: average amount', () => {
  it.each([
    ['JPY', ['100', '101', '101'], '101'],
    ['JPY', ['100', '101'], '101'],
    ['PLN', ['10.00', '10.00', '10.01', '10.01'], '10.01'],
    ['PLN', ['0.10', '0.10', '0.10'], '0.1'],
    ['KWD', ['1.000', '1.000', '1.002'], '1.001'],
  ])('rounds %s amounts %j half up to %s', (currencyCode, values, expected) => {
    // Pad to the minimum of 3 rows by repeating the whole set, which keeps the average.
    const repeated = values.length < 3 ? [...values, ...values] : values;
    const found = detect(amounts(...repeated).map((r) => ({ ...r, currencyCode })));
    expect(found[0]!.amount).toBe(expected);
  });

  it('refuses a currency without known decimals', () => {
    expect(() => detect(rows(monthly(3), { currencyCode: 'XXX' }))).toThrow('XXX');
  });
});

describe('detectRecurringCandidates: candidate fields', () => {
  it('describes the group', () => {
    const input = rows(monthly(4, '2026-08-10'), { categoryId: 'cat-1' });
    expect(detect(input)).toEqual([
      {
        signature: 'netflix|acc-1|PLN|expense',
        name: 'Netflix',
        type: 'expense',
        accountId: 'acc-1',
        currencyCode: 'PLN',
        amount: '49',
        unit: 'month',
        interval: 1,
        startDate: '2026-12-10',
        categoryId: 'cat-1',
        occurrenceCount: 4,
        lastDate: '2026-11-10',
        // 0.4 * 4/12 + 0.6 * (almost 1): month lengths differ.
        confidence: 'medium',
        transactionIds: input.map((r) => r.id).reverse(),
      },
    ]);
  });

  it('answers the same for shuffled rows', () => {
    // Two spellings equally often, so the name depends on which row comes first by date.
    const input = monthly(10).map((day, i) => row(day, { note: i % 2 ? 'NETFLIX' : 'Netflix' }));
    const shuffled = [3, 9, 0, 7, 1, 5, 8, 2, 6, 4].map((i) => input[i]!);
    const found = detect(input);
    expect(found).toHaveLength(1);
    expect(detect(shuffled)).toEqual(found);
  });

  it.each<[string, string[], string]>([
    ['a month later', monthly(3, '2026-08-10'), '2026-11-10'],
    ['clamped after a month end', ['2025-11-30', '2025-12-31', '2026-01-31'], '2026-02-28'],
    ['N days later', every(28, 4), '2026-04-27'],
  ])('starts the schedule %s', (_, days, startDate) => {
    expect(detect(rows(days))[0]).toMatchObject({ startDate, lastDate: days.at(-1) });
  });

  it('takes the most common raw note as the name', () => {
    const notes = ['NETFLIX', 'Netflix', 'Netflix'];
    expect(detect(monthly(3).map((day, i) => row(day, { note: notes[i]! })))[0]!.name).toBe('Netflix');
  });

  it('cuts the name at 200 characters', () => {
    expect(detect(rows(monthly(3), { note: 'a'.repeat(250) }))[0]!.name).toBe('a'.repeat(200));
  });

  it.each<[string, (string | null)[], string | null]>([
    ['the most common category', ['a', 'b', 'b'], 'b'],
    ['the only category used', [null, null, 'a'], 'a'],
    ['no category on a tie', ['a', 'a', 'b', 'b'], null],
    ['no category when no row has one', [null, null, null], null],
  ])('suggests %s', (_, categories, expected) => {
    const input = monthly(categories.length).map((day, i) => row(day, { categoryId: categories[i]! }));
    expect(detect(input)[0]!.categoryId).toBe(expected);
  });

  it('lists the 10 newest transactions', () => {
    const input = rows(monthly(11));
    expect(detect(input)[0]!.transactionIds).toEqual(
      input
        .slice(1)
        .map((r) => r.id)
        .reverse(),
    );
  });

  it('keeps the 50 most confident candidates, the most confident first', () => {
    const weak = Array.from({ length: 50 }, (_, i) => rows(monthly(3), { accountId: `weak-${i}` })).flat();
    const strong = rows(every(30, 8), { accountId: 'strong' });
    const found = detect([...weak, ...strong]);
    expect(found).toHaveLength(50);
    expect(found[0]!.accountId).toBe('strong');
  });

  it('drops excluded candidates before keeping the top 50', () => {
    const strong = Array.from({ length: 50 }, (_, i) => rows(every(30, 8), { accountId: `strong-${i}` })).flat();
    const weak = rows(monthly(3), { accountId: 'weak' });
    const found = detectRecurringCandidates([...strong, ...weak], {
      ...options,
      exclude: (candidate) => candidate.accountId.startsWith('strong-'),
    });
    expect(found.map((c) => c.accountId)).toEqual(['weak']);
  });
});

describe('matchesRecurringName', () => {
  const on = (name: string, accountId = 'acc-1', type: 'income' | 'expense' = 'expense') => ({ name, accountId, type });

  it.each([
    ['Netflix', 'Netflix'],
    ['NETFLIX', 'netflix'],
    ['Netflix', 'Netflix subscription'],
    ['Netflix subscription', 'Netflix'],
    ['Digital Ocean', 'DigitalOcean'],
    ['Netflix 12345678', 'Netflix'],
  ])('matches %j with %j', (a, b) => {
    expect(matchesRecurringName(on(a), on(b))).toBe(true);
  });

  it.each([
    ['Netflix', 'Spotify'],
    ['', 'Netflix'],
    ['Netflix', ''],
  ])('does not match %j with %j', (a, b) => {
    expect(matchesRecurringName(on(a), on(b))).toBe(false);
  });

  it('does not match across accounts or types', () => {
    expect(matchesRecurringName(on('Netflix'), on('Netflix', 'acc-2'))).toBe(false);
    expect(matchesRecurringName(on('Netflix'), on('Netflix', 'acc-1', 'income'))).toBe(false);
  });
});
