import { nextOccurrenceAfter, type RecurringPaymentDto } from '@mt/shared';

export interface Occurrence {
  rule: RecurringPaymentDto;
  /** Day as YYYY-MM-DD. */
  date: string;
  /**
   * The day is before the user's today, or, while that is unknown, before the day before the load day: the occurrence
   * is due and not yet recorded or skipped.
   */
  overdue: boolean;
}

/** A daily rule over a year fits; a longer list is not readable anyway. */
const MAX_PER_RULE = 400;

/** Adds `days` to a YYYY-MM-DD day. */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The day a date must be before to be overdue: `today`, the user's local date, once it is known. In a server render
 * and while the page hydrates `today` is null and the day is the one before `loadedOn`, the UTC date the data was
 * loaded on: every time zone's local date is at least that day, so a date before it is overdue for every user and
 * its label never shows and then disappears. With neither known it is null and nothing is overdue.
 */
export function overdueBefore(today: string | null, loadedOn: string | undefined): string | null {
  return today ?? (loadedOn === undefined ? null : addDays(loadedOn, -1));
}

/**
 * Whether an active rule's next payment is before `before`, the day from `overdueBefore`. With `before` null nothing
 * is overdue.
 */
export function isOverdue(rule: RecurringPaymentDto, before: string | null): boolean {
  return before !== null && rule.status === 'active' && rule.nextDate !== null && rule.nextDate < before;
}

/**
 * The occurrences of the active rules from their next date up to `through` (inclusive), by date. Occurrences before
 * `before`, the day from `overdueBefore`, are overdue and come first because they start at the rule's own `nextDate`;
 * with `before` null none is marked overdue. Paused and ended rules are left out.
 */
export function upcomingOccurrences(
  rules: RecurringPaymentDto[],
  before: string | null,
  through: string,
): Occurrence[] {
  const list: Occurrence[] = [];
  for (const rule of rules) {
    let date = rule.status === 'active' ? rule.nextDate : null;
    for (let count = 0; date !== null && date <= through && count < MAX_PER_RULE; count += 1) {
      list.push({ rule, date, overdue: before !== null && date < before });
      date = nextOccurrenceAfter(rule, date, rule.endDate);
    }
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name));
}
