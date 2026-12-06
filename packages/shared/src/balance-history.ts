import { z } from 'zod';

/** The longest range, in days, one request may cover. */
export const MAX_BALANCE_HISTORY_DAYS = 366;

const DAY_MS = 86_400_000;

/** The number of days from `from` to `to`, both included. */
const spanDays = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;

const rangeIsValid = (from: string, to: string) => {
  const days = spanDays(from, to);
  return days >= 1 && days <= MAX_BALANCE_HISTORY_DAYS;
};

export const balanceHistoryQuery = z
  .object({
    /** First day, `YYYY-MM-DD` (UTC). Defaults to the first day of `to`'s month. */
    from: z.iso.date().optional(),
    /** Last day, `YYYY-MM-DD` (UTC). Defaults to today and is capped at it. */
    to: z.iso.date().optional(),
    /** One account of the user, even one excluded from statistics. Absent: all accounts counted in statistics. */
    accountId: z.string().min(1).optional(),
  })
  .refine((query) => !query.from || !query.to || rangeIsValid(query.from, query.to), {
    message: `from must not be after to, and the range is at most ${MAX_BALANCE_HISTORY_DAYS} days`,
    path: ['from'],
  });
export type BalanceHistoryQuery = z.infer<typeof balanceHistoryQuery>;

/**
 * The effective days of a query on `today` (`YYYY-MM-DD`, UTC): `to` defaults to today and is capped at it, `from`
 * defaults to the first day of `to`'s month. A `from` after today (with no `to`) stays, so the range has no days.
 * `null` when the requested range, before the cap, is reversed or longer than 366 days.
 */
export function resolveBalanceHistoryRange(
  query: Pick<BalanceHistoryQuery, 'from' | 'to'>,
  today: string,
): { from: string; to: string } | null {
  const requestedTo = query.to ?? today;
  const from = query.from ?? `${requestedTo.slice(0, 7)}-01`;
  const startsAfterToday = query.to === undefined && from > today;
  if (!startsAfterToday && !rangeIsValid(from, requestedTo)) return null;
  return { from, to: requestedTo < today ? requestedTo : today };
}

export interface BalanceHistoryDto {
  /** Effective first day, `YYYY-MM-DD`. */
  from: string;
  /** Effective last day, capped at today. */
  to: string;
  accountId: string | null;
  /** The base currency; every amount is in it. */
  currencyCode: string | null;
  /** Balance at the end of the day before `from`: the previous period's close. */
  opening: string;
  /** Every day from `from` to `to`, oldest first; empty when `from` is after today. */
  points: { date: string; balance: string }[];
  /** The last point's balance; `opening` when there are no points. */
  closing: string;
  /** `closing` minus `opening`. */
  change: string;
}
