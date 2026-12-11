/**
 * Which transactions could be the two legs of one transfer. Ranges, limits and ordering follow MoneyMatter's transfer
 * recommendations (AGPL-3.0, see NOTICE.md).
 */
import Big from 'big.js';

/** The other leg's base-currency amount is within this share of the transaction's, either side. */
export const TRANSFER_AMOUNT_RANGE = '0.1';
/** The other leg is dated within this many days, either side. */
export const TRANSFER_DAYS_RANGE = 14;
/** How many recommendations one transaction gets at most. */
export const TRANSFER_RECOMMENDATIONS_LIMIT = 7;
/** How many matches a scan lists per expense at most. */
export const TRANSFER_MATCHES_PER_EXPENSE = 4;
/** A scan leaves out pairs that score less, out of 100. */
export const TRANSFER_MIN_CONFIDENCE = 50;
/** The longest range a scan accepts. */
export const TRANSFER_SCAN_MAX_DAYS = 366;
/** The range a scan covers when none is asked for. */
export const TRANSFER_SCAN_DEFAULT_DAYS = 90;

const MS_PER_DAY = 86_400_000;

/** The number of the UTC day an instant falls on. */
const utcDay = (time: Date | string): number => Math.floor(new Date(time).getTime() / MS_PER_DAY);

/** What the ordering and the score read of a transaction. */
export interface TransferSide {
  currencyCode: string;
  /** The value in the base currency. */
  refAmount: string;
  time: Date | string;
}

export function isTransferAmountMatch(refAmount: string, otherRefAmount: string): boolean {
  return new Big(otherRefAmount).minus(refAmount).abs().lte(new Big(refAmount).times(TRANSFER_AMOUNT_RANGE));
}

/** The instants the other leg may be dated at: whole UTC days, both ends included. */
export function transferDateWindow(time: Date): { from: Date; to: Date } {
  const day = utcDay(time);
  return {
    from: new Date((day - TRANSFER_DAYS_RANGE) * MS_PER_DAY),
    to: new Date((day + TRANSFER_DAYS_RANGE + 1) * MS_PER_DAY - 1),
  };
}

/** Best candidate for the other leg first: the same currency, then the closest base amount, then the closest date. */
export function transferCandidateOrder(source: TransferSide): (a: TransferSide, b: TransferSide) => number {
  const otherCurrency = (side: TransferSide) => (side.currencyCode === source.currencyCode ? 0 : 1);
  const amountGap = (side: TransferSide) => new Big(side.refAmount).minus(source.refAmount).abs();
  const timeGap = (side: TransferSide) => Math.abs(new Date(side.time).getTime() - new Date(source.time).getTime());
  return (a, b) => otherCurrency(a) - otherCurrency(b) || amountGap(a).cmp(amountGap(b)) || timeGap(a) - timeGap(b);
}

/** What each part of the score is worth when the pair agrees fully on it; together 100. */
const CONFIDENCE_WEIGHTS = { amount: 50, date: 30, currency: 20 };

/**
 * How likely an income is the other leg of an expense, as a whole number up to 100. The amount part falls to 0 as the
 * base amounts drift {@link TRANSFER_AMOUNT_RANGE} of the expense's apart, the date part as the UTC days drift
 * {@link TRANSFER_DAYS_RANGE} apart; the same currency adds the rest.
 */
export function transferConfidence(expense: TransferSide, income: TransferSide): number {
  const range = new Big(expense.refAmount).times(TRANSFER_AMOUNT_RANGE).abs();
  // An expense worth 0 has no range to drift across.
  const amountDrift = range.eq(0) ? new Big(0) : new Big(income.refAmount).minus(expense.refAmount).abs().div(range);
  const days = Math.min(Math.abs(utcDay(income.time) - utcDay(expense.time)), TRANSFER_DAYS_RANGE);
  return new Big(CONFIDENCE_WEIGHTS.amount)
    .times(new Big(1).minus(amountDrift))
    .plus(new Big(CONFIDENCE_WEIGHTS.date).times(TRANSFER_DAYS_RANGE - days).div(TRANSFER_DAYS_RANGE))
    .plus(expense.currencyCode === income.currencyCode ? CONFIDENCE_WEIGHTS.currency : 0)
    .round(0, Big.roundHalfUp)
    .toNumber();
}
