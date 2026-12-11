// The range presets follow MoneyMatter's period selector (AGPL-3.0, see NOTICE.md).
import { DISPLAY_LOCALE, formatDate, formatDayMonth } from '~/lib/format';
import { monthLabel, monthLabelShort, shiftMonth } from '~/lib/months';

import {
  CASH_FLOW_CAP,
  reportBuckets,
  reportRangeProblem,
  reportRangeQuery,
  type CashFlowDto,
  type ReportGranularity,
  type ReportRange,
} from '@mt/shared';

/** The groupings the Analytics page offers, finest first. */
export const GRANULARITIES = ['week', 'month', 'quarter', 'year'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

/** Every grouping a report can have, as the page names it. */
export const GRANULARITY_LABELS: Record<ReportGranularity, string> = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
  quarter: 'Quarter',
  year: 'Year',
};

/** The Analytics URL: a report range and its grouping, or the `month` of an old link. */
export interface ReportSearch {
  from?: string;
  to?: string;
  granularity?: Granularity;
  month?: string;
}

export interface ResolvedReportRange extends ReportRange {
  granularity: Granularity;
}

export const RANGE_PRESETS = [
  { id: 'this-month', label: 'This month' },
  { id: 'last-3-months', label: 'Last 3 months' },
  { id: 'last-6-months', label: 'Last 6 months' },
  { id: 'last-12-months', label: 'Last 12 months' },
  { id: 'this-year', label: 'This year' },
  { id: 'previous-year', label: 'Previous year' },
  { id: 'all-time', label: 'All time' },
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number]['id'];

/** The last day of a `YYYY-MM` month. */
function monthEnd(month: string): string {
  const next = new Date(`${shiftMonth(month, 1)}-01T00:00:00Z`);
  return new Date(next.getTime() - 86_400_000).toISOString().slice(0, 10);
}

/** The `count` whole months ending with `month`. */
function monthsEndingAt(month: string, count: number): ReportRange {
  return { from: `${shiftMonth(month, 1 - count)}-01`, to: monthEnd(month) };
}

/** The days a preset covers on `today`; `earliest` is the first day of the user's statistics. */
export function presetRange(preset: RangePreset, today: string, earliest: string | null): ReportRange {
  const month = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  switch (preset) {
    case 'this-month':
      return monthsEndingAt(month, 1);
    case 'last-3-months':
      return monthsEndingAt(month, 3);
    case 'last-6-months':
      return monthsEndingAt(month, 6);
    case 'last-12-months':
      return monthsEndingAt(month, 12);
    case 'this-year':
      return { from: `${year}-01-01`, to: today };
    case 'previous-year':
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    case 'all-time': {
      const first = earliest ?? `${month}-01`;
      return { from: first < today ? first : today, to: today };
    }
  }
}

/** The first preset that covers exactly this range, or undefined for a custom range. */
export function matchPreset(range: ReportRange, today: string, earliest: string | null): RangePreset | undefined {
  return RANGE_PRESETS.find(({ id }) => {
    const days = presetRange(id, today, earliest);
    return days.from === range.from && days.to === range.to;
  })?.id;
}

/** Why the range cannot be grouped this way, as the disabled choice's tooltip says it; null when it can. */
export function granularityProblem(range: ReportRange, granularity: Granularity): string | null {
  return reportRangeProblem(range, granularity, CASH_FLOW_CAP)
    ? `This range has more than ${CASH_FLOW_CAP.maxBuckets} ${granularity}s. Pick a shorter range to group by ${granularity}.`
    : null;
}

/** `granularity`, or the next coarser one the range fits; undefined when it fits none. */
export function fitGranularity(range: ReportRange, granularity: Granularity): Granularity | undefined {
  return GRANULARITIES.slice(GRANULARITIES.indexOf(granularity)).find((g) => !granularityProblem(range, g));
}

/**
 * The range and grouping the page shows for its URL. `from` and `to` win over `month`; without them it is the 12 whole
 * months ending at `month`, or at today's month. A range the report refuses falls back to that default.
 */
export function resolveReportRange(search: ReportSearch, today: string): ResolvedReportRange {
  const granularity = search.granularity ?? 'month';
  const asked = reportRangeQuery.safeParse({ from: search.from, to: search.to, granularity });
  if (asked.success) {
    const range = { from: asked.data.from, to: asked.data.to };
    const fitting = fitGranularity(range, granularity);
    if (fitting) return { ...range, granularity: fitting };
  }
  const range = monthsEndingAt(search.month ?? today.slice(0, 7), 12);
  return { ...range, granularity: fitGranularity(range, granularity) ?? 'month' };
}

/** The range written out, such as "1 Apr 2025 – 31 Mar 2026". */
export function formatRange({ from, to }: ReportRange): string {
  return `${formatDate(from)} – ${formatDate(to)}`;
}

const shortMonth = new Intl.DateTimeFormat(DISPLAY_LOCALE, { month: 'short', timeZone: 'UTC' });

/**
 * A report's periods with the name each has in a table (`label`) and the shorter one on a chart axis (`axisLabel`).
 * A month's axis name takes its year once there are more than 12, so no two read the same.
 */
export function labelPeriods<Period>({
  from,
  to,
  granularity,
  periods,
}: Pick<CashFlowDto, 'from' | 'to' | 'granularity'> & {
  /** One per bucket of the range, oldest first. */
  periods: Period[];
}) {
  const buckets = reportBuckets({ from, to }, granularity);
  return periods.map((period, i) => {
    const { key, label } = buckets[i]!;
    const names =
      granularity === 'month'
        ? {
            label: monthLabel(key),
            axisLabel: periods.length > 12 ? monthLabelShort(key) : shortMonth.format(new Date(`${key}-01T00:00:00Z`)),
          }
        : granularity === 'week'
          ? { label: `Week of ${formatDate(key)}`, axisLabel: formatDayMonth(key) }
          : { label, axisLabel: label };
    return { ...period, key, ...names };
  });
}
