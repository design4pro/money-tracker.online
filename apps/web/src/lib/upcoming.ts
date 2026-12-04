import { nextOccurrenceAfter, type RecurringPaymentDto } from '@mt/shared';

export interface Occurrence {
  rule: RecurringPaymentDto;
  /** Day as YYYY-MM-DD. */
  date: string;
  /** The day is before the user's today: the occurrence is due and not yet recorded or skipped. */
  overdue: boolean;
}

/** A daily rule over a year fits; a longer list is not readable anyway. */
const MAX_PER_RULE = 400;

/** Adds `days` to a YYYY-MM-DD day. */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Whether an active rule's next payment is before `today`, the user's local date. With `today` unknown (null, in a
 * server render and while the page hydrates) nothing is overdue, so a label never shows and then disappears.
 */
export function isOverdue(rule: RecurringPaymentDto, today: string | null): boolean {
  return today !== null && rule.status === 'active' && rule.nextDate !== null && rule.nextDate < today;
}

/**
 * The occurrences of the active rules from their next date up to `through` (inclusive), by date. Occurrences before
 * `today`, the user's local date, are overdue and come first because they start at the rule's own `nextDate`; with
 * `today` unknown (null) none is marked overdue. Paused and ended rules are left out.
 */
export function upcomingOccurrences(rules: RecurringPaymentDto[], today: string | null, through: string): Occurrence[] {
  const list: Occurrence[] = [];
  for (const rule of rules) {
    let date = rule.status === 'active' ? rule.nextDate : null;
    for (let count = 0; date !== null && date <= through && count < MAX_PER_RULE; count += 1) {
      list.push({ rule, date, overdue: today !== null && date < today });
      date = nextOccurrenceAfter(rule, date, rule.endDate);
    }
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name));
}
