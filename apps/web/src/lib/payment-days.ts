import Big from 'big.js';
import { addDays, type Occurrence } from '~/lib/upcoming';

// The rules follow MoneyMatter's upcoming-payments strip (AGPL-3.0, see NOTICE.md).

/** A payment due within this many days of the reader's today is "due soon". */
export const DUE_SOON_DAYS = 3;

export type PaymentState = 'overdue' | 'due-soon' | null;

/** One day of the Recurring strip. Amounts are decimal strings in the base currency. */
export interface PaymentDay {
  /** YYYY-MM-DD. */
  date: string;
  out: string;
  in: string;
  /** Overdue when any payment on the day is, else due soon when any is, else null. */
  state: PaymentState;
  /** Payments on the day with no base-currency value (no exchange rate), left out of `out` and `in`. */
  unconverted: number;
}

/**
 * Whether an occurrence is overdue, due soon (dated within `DUE_SOON_DAYS` of `today`), or neither. With `today`
 * unknown (the server render and hydration) nothing is due soon, so the label never shows and then disappears.
 */
export function occurrenceState(occurrence: Occurrence, today: string | null): PaymentState {
  if (occurrence.overdue) return 'overdue';
  if (today !== null && occurrence.date <= addDays(today, DUE_SOON_DAYS)) return 'due-soon';
  return null;
}

/**
 * The occurrences summed per day from `from` through `to` (inclusive), one entry per day. An occurrence dated before
 * `from` (an overdue one) counts on `from`. Sums use each rule's `refAmount`; one without it counts in `unconverted`.
 */
export function paymentDays(
  occurrences: Occurrence[],
  from: string,
  through: string,
  today: string | null,
): PaymentDay[] {
  const days: { date: string; out: Big; in: Big; state: PaymentState; unconverted: number }[] = [];
  const index = new Map<string, number>();
  for (let date = from; date <= through; date = addDays(date, 1)) {
    index.set(date, days.length);
    days.push({ date, out: new Big(0), in: new Big(0), state: null, unconverted: 0 });
  }
  for (const occurrence of occurrences) {
    const day = days[index.get(occurrence.date < from ? from : occurrence.date) ?? -1];
    if (!day) continue;
    const { refAmount, type } = occurrence.rule;
    if (refAmount === null) day.unconverted += 1;
    else if (type === 'income') day.in = day.in.plus(refAmount);
    else day.out = day.out.plus(refAmount);
    const state = occurrenceState(occurrence, today);
    if (state === 'overdue' || (state === 'due-soon' && day.state === null)) day.state = state;
  }
  return days.map((day) => ({ ...day, out: day.out.toFixed(), in: day.in.toFixed() }));
}
