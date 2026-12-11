import { describe, expect, it } from 'vitest';

import {
  CASH_FLOW_CAP,
  capReportRange,
  isWholeMonths,
  NET_WORTH_HISTORY_CAP,
  PIVOT_CAP,
  previousRange,
  reportBuckets,
  reportRangeProblem,
  reportRangeQuery,
  type ReportGranularity,
} from '../src';

type Row = [key: string, periodStart: string, periodEnd: string, label: string];

const cases: { name: string; from: string; to: string; granularity: ReportGranularity; buckets: Row[] }[] = [
  {
    name: 'an ISO week across a year boundary, from Monday to Sunday',
    from: '2024-12-28',
    to: '2025-01-07',
    granularity: 'week',
    buckets: [
      ['2024-12-23', '2024-12-28', '2024-12-29', 'Wk of 2024-12-23'],
      ['2024-12-30', '2024-12-30', '2025-01-05', 'Wk of 2024-12-30'],
      ['2025-01-06', '2025-01-06', '2025-01-07', 'Wk of 2025-01-06'],
    ],
  },
  {
    name: 'the months around a leap-year February',
    from: '2024-01-31',
    to: '2024-03-01',
    granularity: 'month',
    buckets: [
      ['2024-01', '2024-01-31', '2024-01-31', 'Jan 2024'],
      ['2024-02', '2024-02-01', '2024-02-29', 'Feb 2024'],
      ['2024-03', '2024-03-01', '2024-03-01', 'Mar 2024'],
    ],
  },
  {
    name: 'every day of the end of a leap-year February',
    from: '2024-02-28',
    to: '2024-03-01',
    granularity: 'day',
    buckets: [
      ['2024-02-28', '2024-02-28', '2024-02-28', '28 Feb 2024'],
      ['2024-02-29', '2024-02-29', '2024-02-29', '29 Feb 2024'],
      ['2024-03-01', '2024-03-01', '2024-03-01', '1 Mar 2024'],
    ],
  },
  {
    name: 'quarters clamped at both ends of the range',
    from: '2024-11-15',
    to: '2025-05-10',
    granularity: 'quarter',
    buckets: [
      ['2024-Q4', '2024-11-15', '2024-12-31', 'Q4 2024'],
      ['2025-Q1', '2025-01-01', '2025-03-31', 'Q1 2025'],
      ['2025-Q2', '2025-04-01', '2025-05-10', 'Q2 2025'],
    ],
  },
  {
    name: 'years clamped at both ends of the range',
    from: '2023-03-15',
    to: '2025-08-10',
    granularity: 'year',
    buckets: [
      ['2023', '2023-03-15', '2023-12-31', '2023'],
      ['2024', '2024-01-01', '2024-12-31', '2024'],
      ['2025', '2025-01-01', '2025-08-10', '2025'],
    ],
  },
  {
    name: 'a single day grouped by month',
    from: '2025-06-15',
    to: '2025-06-15',
    granularity: 'month',
    buckets: [['2025-06', '2025-06-15', '2025-06-15', 'Jun 2025']],
  },
  { name: 'no days at all', from: '2025-06-16', to: '2025-06-15', granularity: 'month', buckets: [] },
];

describe('reportBuckets', () => {
  it.each(cases)('$name', ({ from, to, granularity, buckets }) => {
    expect(reportBuckets({ from, to }, granularity)).toEqual(
      buckets.map(([key, periodStart, periodEnd, label]) => ({ key, periodStart, periodEnd, label })),
    );
  });
});

describe('previousRange', () => {
  it.each([
    // Whole months: the same number of whole months immediately before.
    { name: 'a month', range: ['2025-03-01', '2025-03-31'], previous: ['2025-02-01', '2025-02-28'] },
    { name: 'a leap-year February', range: ['2024-02-01', '2024-02-29'], previous: ['2024-01-01', '2024-01-31'] },
    { name: 'a quarter', range: ['2025-01-01', '2025-03-31'], previous: ['2024-10-01', '2024-12-31'] },
    { name: 'a year', range: ['2025-01-01', '2025-12-31'], previous: ['2024-01-01', '2024-12-31'] },
    // Otherwise: the same number of days immediately before.
    { name: 'ten days', range: ['2025-03-11', '2025-03-20'], previous: ['2025-03-01', '2025-03-10'] },
    { name: 'a month so far', range: ['2025-03-01', '2025-03-30'], previous: ['2025-01-30', '2025-02-28'] },
    { name: 'a range starting mid-month', range: ['2025-03-02', '2025-03-31'], previous: ['2025-01-31', '2025-03-01'] },
    { name: 'one day', range: ['2025-01-01', '2025-01-01'], previous: ['2024-12-31', '2024-12-31'] },
  ])('of $name', ({ range: [from, to], previous: [previousFrom, previousTo] }) => {
    expect(previousRange({ from: from!, to: to! })).toEqual({ from: previousFrom, to: previousTo });
  });
});

describe('isWholeMonths', () => {
  it.each([
    { from: '2025-03-01', to: '2025-03-31', whole: true },
    { from: '2024-01-01', to: '2024-02-29', whole: true },
    { from: '2025-02-01', to: '2025-02-28', whole: true },
    { from: '2024-02-01', to: '2024-02-28', whole: false },
    { from: '2025-03-02', to: '2025-03-31', whole: false },
    { from: '2025-03-01', to: '2025-03-30', whole: false },
    { from: '2025-04-01', to: '2025-03-31', whole: false },
  ])('$from to $to: $whole', ({ from, to, whole }) => {
    expect(isWholeMonths({ from, to })).toBe(whole);
  });
});

describe('reportRangeQuery', () => {
  const query = { from: '2025-01-01', to: '2025-01-31', granularity: 'week' };

  it('accepts a range, also of a single day', () => {
    expect(reportRangeQuery.parse(query)).toEqual(query);
    expect(reportRangeQuery.safeParse({ ...query, to: query.from }).success).toBe(true);
  });

  it.each([
    { name: 'a reversed range', change: { from: '2025-02-01' }, path: 'from' },
    { name: 'a day that does not exist', change: { to: '2025-02-29' }, path: 'to' },
    { name: 'a time instead of a day', change: { from: '2025-01-01T00:00:00Z' }, path: 'from' },
    { name: 'an unknown granularity', change: { granularity: 'decade' }, path: 'granularity' },
    { name: 'a missing end', change: { to: undefined }, path: 'to' },
  ])('rejects $name', ({ change, path }) => {
    const result = reportRangeQuery.safeParse({ ...query, ...change });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain(path);
  });
});

describe('reportRangeProblem', () => {
  it.each([
    // Cash flow: 366 daily buckets, 500 of any granularity.
    { report: 'cash flow', cap: CASH_FLOW_CAP, from: '2024-01-01', to: '2024-12-31', granularity: 'day', ok: true },
    { report: 'cash flow', cap: CASH_FLOW_CAP, from: '2024-01-01', to: '2025-01-01', granularity: 'day', ok: false },
    { report: 'cash flow', cap: CASH_FLOW_CAP, from: '1984-01-01', to: '2025-08-31', granularity: 'month', ok: true },
    { report: 'cash flow', cap: CASH_FLOW_CAP, from: '1984-01-01', to: '2025-09-01', granularity: 'month', ok: false },
    // Net worth history: 500 points, week or coarser.
    {
      report: 'net worth',
      cap: NET_WORTH_HISTORY_CAP,
      from: '2025-01-06',
      to: '2025-01-06',
      granularity: 'week',
      ok: true,
    },
    {
      report: 'net worth',
      cap: NET_WORTH_HISTORY_CAP,
      from: '2025-01-06',
      to: '2025-01-06',
      granularity: 'day',
      ok: false,
    },
    {
      report: 'net worth',
      cap: NET_WORTH_HISTORY_CAP,
      from: '1526-01-01',
      to: '2025-12-31',
      granularity: 'year',
      ok: true,
    },
    {
      report: 'net worth',
      cap: NET_WORTH_HISTORY_CAP,
      from: '1525-12-31',
      to: '2025-12-31',
      granularity: 'year',
      ok: false,
    },
    // Pivot: 120 columns, week or coarser.
    { report: 'pivot', cap: PIVOT_CAP, from: '2016-01-01', to: '2025-12-31', granularity: 'month', ok: true },
    { report: 'pivot', cap: PIVOT_CAP, from: '2015-12-31', to: '2025-12-31', granularity: 'month', ok: false },
    { report: 'pivot', cap: PIVOT_CAP, from: '2025-01-06', to: '2025-01-06', granularity: 'day', ok: false },
  ] as const)('$report, $from to $to by $granularity: allowed $ok', ({ cap, from, to, granularity, ok }) => {
    expect(reportRangeProblem({ from, to }, granularity, cap) === null).toBe(ok);
  });

  it('says what to change', () => {
    const range = { from: '2000-01-01', to: '2025-12-31' };
    expect(reportRangeProblem(range, 'month', PIVOT_CAP)).toBe(
      'the range has more than 120 buckets by month; pick a coarser granularity or a shorter range',
    );
    expect(reportRangeProblem(range, 'day', PIVOT_CAP)).toBe('granularity must be one of week, month, quarter, year');
  });
});

describe('capReportRange', () => {
  it.each([
    { name: 'ends a range today', to: '2025-12-31', effective: '2025-06-15' },
    { name: 'keeps a range that ended before today', to: '2025-05-31', effective: '2025-05-31' },
  ])('$name', ({ to, effective }) => {
    expect(capReportRange({ from: '2025-01-01', to }, '2025-06-15')).toEqual({ from: '2025-01-01', to: effective });
  });

  it('leaves a range that starts after today with no buckets', () => {
    expect(reportBuckets(capReportRange({ from: '2025-07-01', to: '2025-12-31' }, '2025-06-15'), 'month')).toEqual([]);
  });
});
