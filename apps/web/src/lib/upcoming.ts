import { nextOccurrenceAfter, type RecurringPaymentDto } from '@mt/shared';

export interface Occurrence {
  rule: RecurringPaymentDto;
  /** Day as YYYY-MM-DD. */
  date: string;
  /** The day is before today: the occurrence is due and not yet recorded or skipped. */
  overdue: boolean;
}

/** A daily rule over a year fits; a longer list is not readable anyway. */
const MAX_PER_RULE = 400;

/** Adds `days` to a YYYY-MM-DD day. */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The occurrences of the active rules from their next date up to `through` (inclusive), by date. Occurrences that
 * are overdue come first because they start at the rule's own `nextDate`; paused and ended rules are left out.
 */
export function upcomingOccurrences(rules: RecurringPaymentDto[], today: string, through: string): Occurrence[] {
  const list: Occurrence[] = [];
  for (const rule of rules) {
    let date = rule.status === 'active' ? rule.nextDate : null;
    for (let count = 0; date !== null && date <= through && count < MAX_PER_RULE; count += 1) {
      list.push({ rule, date, overdue: date < today });
      date = nextOccurrenceAfter(rule, date, rule.endDate);
    }
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name));
}
