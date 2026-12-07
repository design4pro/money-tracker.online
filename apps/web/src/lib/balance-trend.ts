import Big from 'big.js';
import { monthLabel, shiftMonth } from '~/lib/months';

import type { BalanceHistoryDto } from '@mt/shared';

/** A row of the Balance trend table: a day and the balance at its end. */
export interface ChangeDay {
  /** `YYYY-MM-DD`. */
  date: string;
  balance: string;
  /** The balance the range started from, at the end of the day before it. */
  opening: boolean;
}

/** The `YYYY-MM-DD` day before `day` (UTC). */
function dayBefore(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * The rows of the Balance trend table, newest first: the day each balance changed and the balance the range opened
 * with. A day that repeats the one before is left out, since the chart draws it as a carried-over stretch, so every
 * figure the chart shows is in the list. Balances are compared as decimals, not as text.
 */
export function changeDays(dto: Pick<BalanceHistoryDto, 'from' | 'opening' | 'points'>): ChangeDay[] {
  const rows: ChangeDay[] = [{ date: dayBefore(dto.from), balance: dto.opening, opening: true }];
  let previous = new Big(dto.opening);
  for (const point of dto.points) {
    if (!previous.eq(point.balance)) rows.push({ date: point.date, balance: point.balance, opening: false });
    previous = new Big(point.balance);
  }
  return rows.reverse();
}

/** The caption over the headline: "Today" for the day the data was loaded on, else "End of {Month Year}". */
export function balanceCaption(dto: Pick<BalanceHistoryDto, 'to'>, month: string, today: string): string {
  return dto.to === today ? 'Today' : `End of ${monthLabel(month)}`;
}

/** The first and last day of a month (`YYYY-MM`), as `YYYY-MM-DD`. */
export function monthRange(month: string): { from: string; to: string } {
  const last = dayBefore(`${shiftMonth(month, 1)}-01`);
  return { from: `${month}-01`, to: last };
}
