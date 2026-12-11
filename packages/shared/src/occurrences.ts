import type { RecurringPaymentDto } from './index';

/** One day of a recurring payment's schedule, with the transaction that pays it. */
export interface OccurrenceDto {
  /** `YYYY-MM-DD`. */
  day: string;
  /**
   * `paid` when a transaction not in the trash pays it. Otherwise `next` for the rule's next occurrence (due or
   * overdue by the reader's own date) and `not_paid` for any other.
   */
  status: 'paid' | 'not_paid' | 'next';
  /** The paying transaction; null unless `status` is `paid`. */
  payment: { transactionId: string; accountId: string; currencyCode: string; amount: string; time: string } | null;
  /**
   * What recording it without an amount would write, in the account's currency; null when it is paid, and when the rule
   * is in another currency with no exchange rate for the day.
   */
  expected: { amount: string; currencyCode: string } | null;
}

/** The answer to recording or unmatching one occurrence; the rule's next occurrence may have moved. */
export interface OccurrenceActionDto {
  occurrence: OccurrenceDto;
  recurringPayment: RecurringPaymentDto;
}

/** A page of occurrences, newest first. */
export interface OccurrencePageDto {
  items: OccurrenceDto[];
  /** Pass as `before` to get the next page; null once the page reaches the start date. */
  nextBefore: string | null;
}
