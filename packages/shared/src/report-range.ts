// Bucketing follows MoneyMatter's stats reports (AGPL-3.0, see NOTICE.md).
import { z } from 'zod';

export const REPORT_GRANULARITIES = ['day', 'week', 'month', 'quarter', 'year'] as const;
export type ReportGranularity = (typeof REPORT_GRANULARITIES)[number];

/** The days a report covers: `YYYY-MM-DD` (UTC), both included. */
export interface ReportRange {
  from: string;
  to: string;
}

/** The accounts a report is narrowed to, comma separated; accounts that do not count in statistics add nothing. */
export const accountIdsParam = z
  .string()
  .transform((value) => {
    const ids = value.split(',').filter(Boolean);
    return ids.length > 0 ? ids : undefined;
  })
  .optional();

/** The query every report over a range takes; each report then applies its own cap (`reportRangeProblem`). */
export const reportRangeQuery = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    granularity: z.enum(REPORT_GRANULARITIES),
  })
  .refine((query) => query.from <= query.to, { message: 'from must not be after to', path: ['from'] });
export type ReportRangeQuery = z.infer<typeof reportRangeQuery>;

/** GET /api/analytics/earliest-date */
export interface EarliestDateDto {
  /** The first day of the user's statistics, `YYYY-MM-DD` (UTC); null when there are none. */
  date: string | null;
}

export interface ReportBucket {
  /** `2025`, `2025-Q1`, `2025-03`, the week's Monday `2025-03-03`, or the day itself. */
  key: string;
  /** The first and last day of the bucket that lie inside the range. */
  periodStart: string;
  periodEnd: string;
  label: string;
}

const DAY_MS = 86_400_000;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Days are counted from 1970-01-01, a Thursday. */
const toDayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const toDay = (dayNumber: number) => new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);

const dateOf = (dayNumber: number) => {
  const date = new Date(dayNumber * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), date: date.getUTCDate() };
};

/** The day number of the first day of a month; `month` counts from 0 and may run past either end of the year. */
const monthStart = (year: number, month: number) => new Date(0).setUTCFullYear(year, month, 1) / DAY_MS;

/** The Monday-to-Sunday weeks, counted so that consecutive weeks have consecutive numbers. */
const weekIndex = (dayNumber: number) => Math.floor((dayNumber + 3) / 7);

interface Grouping {
  /** The number of the period a day falls in; consecutive periods have consecutive numbers. */
  index: (dayNumber: number) => number;
  /** The first day of a period. */
  start: (index: number) => number;
  /** `start` is the first day of the whole period, even when the range cuts into it. */
  key: (start: number) => string;
  label: (start: number) => string;
}

const GROUPINGS: Record<ReportGranularity, Grouping> = {
  day: {
    index: (day) => day,
    start: (index) => index,
    key: toDay,
    label: (start) => {
      const { year, month, date } = dateOf(start);
      return `${date} ${MONTH_NAMES[month]} ${year}`;
    },
  },
  week: {
    index: weekIndex,
    start: (index) => index * 7 - 3,
    key: toDay,
    label: (start) => `Wk of ${toDay(start)}`,
  },
  month: {
    index: (day) => dateOf(day).year * 12 + dateOf(day).month,
    start: (index) => monthStart(0, index),
    key: (start) => toDay(start).slice(0, 7),
    label: (start) => `${MONTH_NAMES[dateOf(start).month]} ${dateOf(start).year}`,
  },
  quarter: {
    index: (day) => dateOf(day).year * 4 + Math.floor(dateOf(day).month / 3),
    start: (index) => monthStart(0, index * 3),
    key: (start) => `${dateOf(start).year}-Q${dateOf(start).month / 3 + 1}`,
    label: (start) => `Q${dateOf(start).month / 3 + 1} ${dateOf(start).year}`,
  },
  year: {
    index: (day) => dateOf(day).year,
    start: (index) => monthStart(index, 0),
    key: (start) => String(dateOf(start).year),
    label: (start) => String(dateOf(start).year),
  },
};

/** How many buckets `reportBuckets` returns, without building them. */
export function reportBucketCount({ from, to }: ReportRange, granularity: ReportGranularity): number {
  if (from > to) return 0;
  const { index } = GROUPINGS[granularity];
  return index(toDayNumber(to)) - index(toDayNumber(from)) + 1;
}

/** The buckets of a range, oldest first, the first and last clamped to the range; none when `from` is after `to`. */
export function reportBuckets(range: ReportRange, granularity: ReportGranularity): ReportBucket[] {
  const grouping = GROUPINGS[granularity];
  const first = toDayNumber(range.from);
  const last = toDayNumber(range.to);
  const firstIndex = grouping.index(first);
  return Array.from({ length: reportBucketCount(range, granularity) }, (_, i) => {
    const start = grouping.start(firstIndex + i);
    return {
      key: grouping.key(start),
      periodStart: toDay(Math.max(start, first)),
      periodEnd: toDay(Math.min(grouping.start(firstIndex + i + 1) - 1, last)),
      label: grouping.label(start),
    };
  });
}

/** Whether the range runs from the first day of a month to the last day of that month or a later one. */
export function isWholeMonths({ from, to }: ReportRange): boolean {
  return from <= to && dateOf(toDayNumber(from)).date === 1 && dateOf(toDayNumber(to) + 1).date === 1;
}

/**
 * The range a report compares with, ending the day before `from`: the same number of whole months when the range is
 * whole months, otherwise the same number of days.
 */
export function previousRange(range: ReportRange): ReportRange {
  const first = toDayNumber(range.from);
  const previousFirst = isWholeMonths(range)
    ? GROUPINGS.month.start(GROUPINGS.month.index(first) - reportBucketCount(range, 'month'))
    : first - reportBucketCount(range, 'day');
  return { from: toDay(previousFirst), to: toDay(first - 1) };
}

/** What one report accepts: the granularities and the most buckets in one request. */
export interface ReportCap {
  granularities: readonly ReportGranularity[];
  maxBuckets: number;
  /** A tighter limit when grouping by day. */
  maxDailyBuckets?: number;
}

const WEEK_OR_COARSER = ['week', 'month', 'quarter', 'year'] as const;

export const CASH_FLOW_CAP: ReportCap = { granularities: REPORT_GRANULARITIES, maxBuckets: 500, maxDailyBuckets: 366 };
/** A bucket is one point. The report also ends its range today (`capReportRange`). */
export const NET_WORTH_HISTORY_CAP: ReportCap = { granularities: WEEK_OR_COARSER, maxBuckets: 500 };
/** The report has no buckets of its own, so it takes any range up to 500 calendar years, like cash flow by year. */
export const SPENDING_BY_CATEGORY_CAP: ReportCap = { granularities: ['year'], maxBuckets: 500 };
/** Like spending by category: no buckets, any range up to 500 calendar years. */
export const MONEY_FLOW_CAP: ReportCap = SPENDING_BY_CATEGORY_CAP;
/** A bucket is one column. */
export const PIVOT_CAP: ReportCap = { granularities: WEEK_OR_COARSER, maxBuckets: 120 };

/** Why a report with this cap refuses the range at this granularity, or null. */
export function reportRangeProblem(range: ReportRange, granularity: ReportGranularity, cap: ReportCap): string | null {
  if (!cap.granularities.includes(granularity)) return `granularity must be one of ${cap.granularities.join(', ')}`;
  const max = (granularity === 'day' ? cap.maxDailyBuckets : undefined) ?? cap.maxBuckets;
  return reportBucketCount(range, granularity) > max
    ? `the range has more than ${max} buckets by ${granularity}; pick a coarser granularity or a shorter range`
    : null;
}

/** The range ending no later than `today`, for a report of the past; it has no buckets when `from` is after today. */
export function capReportRange({ from, to }: ReportRange, today: string): ReportRange {
  return { from, to: to < today ? to : today };
}
