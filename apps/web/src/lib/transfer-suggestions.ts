import { localToday } from '~/lib/local-date';
import { addDays } from '~/lib/upcoming';

import type { TransferSuggestionsDto } from '@mt/shared';

/** How many days "Find transfers" scans until the user picks a range; the API's own default. */
const DEFAULT_SCAN_DAYS = 90;

/**
 * The range "Find transfers" opens with, as `YYYY-MM-DD`. It ends on the user's own day, the one the transaction form
 * saves.
 */
export function defaultScanRange(today = localToday()): { from: string; to: string } {
  return { from: addDays(today, 1 - DEFAULT_SCAN_DAYS), to: today };
}

/**
 * The suggestions that are left once an expense and an income are linked: neither can be in another pair. An expense
 * with no match left goes too, and comes off `total`, so the next page starts at `items.length`.
 */
export function withoutLinked(
  { total, items }: TransferSuggestionsDto,
  expenseId: string,
  incomeId: string,
): TransferSuggestionsDto {
  const left = items
    .filter((item) => item.expense.id !== expenseId)
    .map((item) => ({ ...item, matches: item.matches.filter((match) => match.transaction.id !== incomeId) }))
    .filter((item) => item.matches.length > 0);
  return { total: total - (items.length - left.length), items: left };
}
