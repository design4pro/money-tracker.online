export const RECURRENCE_UNITS = ['day', 'week', 'month', 'year'] as const;
export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number];

/** What a recurring payment is for. It applies to income and expense alike. */
export const RECURRING_KINDS = ['subscription', 'bill', 'installment'] as const;
export type RecurringKind = (typeof RECURRING_KINDS)[number];
export const DEFAULT_RECURRING_KIND: RecurringKind = 'subscription';
/** An installment is a finite plan, so it cannot be without an end date. */
export const INSTALLMENT_NEEDS_END_DATE = 'an installment needs an end date';

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface Recurrence {
  /** First occurrence, `YYYY-MM-DD`. Month and year steps keep this day of the month (clamped in short months). */
  startDate: string;
  unit: RecurrenceUnit;
  /** Every `interval` units, at least 1. */
  interval: number;
}

const parse = (day: string) => day.split('-').map(Number) as [number, number, number];
const format = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** True for a real calendar day in `YYYY-MM-DD` form. */
export function isValidDay(day: string): boolean {
  if (!DAY_PATTERN.test(day)) return false;
  const [y, m, d] = parse(day);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m - 1);
}

/**
 * The `index`-th occurrence (0 is the start date). It is computed from the start date rather than from the previous
 * occurrence, so a rule starting on the 31st returns to the 31st after a shorter month instead of drifting to the 28th.
 */
export function occurrenceAt(rule: Recurrence, index: number): string {
  const [year, month, day] = parse(rule.startDate);
  const steps = index * rule.interval;
  if (rule.unit === 'day' || rule.unit === 'week') {
    return format(Date.UTC(year, month - 1, day) + steps * (rule.unit === 'week' ? 7 : 1) * 86_400_000);
  }
  const months = rule.unit === 'year' ? steps * 12 : steps;
  const total = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(total / 12);
  const targetMonth = total % 12;
  return format(Date.UTC(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth))));
}

/** The index of the last occurrence on or before `day`, which must not be before the start date. */
function lastIndexOnOrBefore(rule: Recurrence, day: string): number {
  const [year, month, date] = parse(rule.startDate);
  const [toYear, toMonth, toDate] = parse(day);
  if (rule.unit === 'day' || rule.unit === 'week') {
    const gap = Math.round((Date.UTC(toYear, toMonth - 1, toDate) - Date.UTC(year, month - 1, date)) / 86_400_000);
    return Math.floor(gap / ((rule.unit === 'week' ? 7 : 1) * rule.interval));
  }
  const months = (toYear - year) * 12 + (toMonth - month);
  const index = Math.floor(months / (rule.interval * (rule.unit === 'year' ? 12 : 1)));
  // The occurrence in `day`'s own month may fall later in that month than `day`.
  return occurrenceAt(rule, index) > day ? index - 1 : index;
}

/** The first occurrence strictly after `day`, or null when it falls after `endDate`. */
export function nextOccurrenceAfter(rule: Recurrence, day: string, endDate: string | null): string | null {
  const occurrence = occurrenceAt(rule, day < rule.startDate ? 0 : lastIndexOnOrBefore(rule, day) + 1);
  return endDate && occurrence > endDate ? null : occurrence;
}

/** True when `day` is on the rule's schedule, from its start date up to `endDate` (inclusive). */
export function isOccurrence(rule: Recurrence, day: string, endDate: string | null): boolean {
  if (!isValidDay(day) || day < rule.startDate || (endDate && day > endDate)) return false;
  return occurrenceAt(rule, lastIndexOnOrBefore(rule, day)) === day;
}

/**
 * How many occurrences fall from the start date to `endDate` (inclusive), or null without an end date. The inverse of
 * `occurrenceAt`: given the day of `occurrenceAt(rule, n - 1)` it returns `n`.
 */
export function occurrenceCount(rule: Recurrence, endDate: string | null): number | null {
  if (!endDate) return null;
  return endDate < rule.startDate ? 0 : lastIndexOnOrBefore(rule, endDate) + 1;
}

/**
 * The day no listed or acted-on occurrence of a rule is after: its next occurrence (`nextDate`), or for an ended rule
 * its end date; an ended rule without an end date has neither, so `today`.
 */
export function newestOccurrenceDay(rule: { nextDate: string | null; endDate: string | null }, today: string): string {
  return rule.nextDate ?? rule.endDate ?? today;
}

/**
 * Up to `limit` of the rule's occurrence days, newest first, strictly before `before` when it is given and none after
 * `newestOccurrenceDay`.
 */
export function occurrencesBefore(
  rule: Recurrence & { nextDate: string | null; endDate: string | null },
  { before, limit, today }: { before?: string; limit: number; today: string },
): string[] {
  const last = newestOccurrenceDay(rule, today);
  const from = before !== undefined && before < last ? before : last;
  const days: string[] = [];
  if (from < rule.startDate) return days;
  for (let index = lastIndexOnOrBefore(rule, from); index >= 0 && days.length < limit; index -= 1) {
    const day = occurrenceAt(rule, index);
    if (before === undefined || day < before) days.push(day);
  }
  return days;
}
