export const RECURRENCE_UNITS = ['day', 'week', 'month', 'year'] as const;
export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number];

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

/** The first occurrence strictly after `day`, or null when it falls after `endDate`. */
export function nextOccurrenceAfter(rule: Recurrence, day: string, endDate: string | null): string | null {
  // Day and week steps jump straight to the neighbourhood; month and year steps are few enough to walk.
  const [y, m, d] = parse(rule.startDate);
  const [ty, tm, td] = parse(day);
  let index = 0;
  if (day >= rule.startDate && (rule.unit === 'day' || rule.unit === 'week')) {
    const gap = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86_400_000);
    index = Math.max(0, Math.floor(gap / ((rule.unit === 'week' ? 7 : 1) * rule.interval)));
  } else if (day >= rule.startDate) {
    const months = (ty - y) * 12 + (tm - m);
    index = Math.max(0, Math.floor(months / (rule.interval * (rule.unit === 'year' ? 12 : 1))));
  }
  for (; ; index += 1) {
    const occurrence = occurrenceAt(rule, index);
    if (endDate && occurrence > endDate) return null;
    if (occurrence > day) return occurrence;
  }
}
