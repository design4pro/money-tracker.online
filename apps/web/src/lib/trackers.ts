import type { MeterTone } from '~/components/dashboard/meter';
import { ApiError } from '~/lib/api-client';
import { formatCount } from '~/lib/format';

import type { TrackerDto } from '@mt/shared';

/** The API's refusals for trackers, in plain words. */
const REFUSALS: Record<string, string> = {
  tracker_needs_category: 'Choose at least one category, or turn off adding transactions automatically.',
  start_after_end: 'The start date is after the end date.',
  unknown_currency: 'That currency is not known. Choose another for the limit.',
  transfer_not_allowed: 'Transfers cannot be added to a tracker. Untick them and try again.',
};

export function trackerRefusalMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code && REFUSALS[error.code]) return REFUSALS[error.code]!;
    if (error.status === 404) return 'This tracker or one of the transactions no longer exists. Reload the page.';
  }
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

/** The bar's colour: over the limit (from the amounts, not the rounded share), from 80% of it, or fine. */
export function trackerTone(tracker: Pick<TrackerDto, 'over' | 'usedPercent'>): MeterTone {
  if (tracker.over) return 'expense';
  return (tracker.usedPercent ?? 0) >= 80 ? 'warning' : 'income';
}

/** The words beside Left: "Over limit", or why there is no share. Null when there is nothing to say. */
export function trackerStatusWord(
  tracker: Pick<TrackerDto, 'over' | 'rateMissing' | 'limit'>,
): { text: string; danger: boolean } | null {
  if (tracker.rateMissing && tracker.limit) return { text: `No rate for ${tracker.limit.currencyCode}`, danger: false };
  if (tracker.over) return { text: 'Over limit', danger: true };
  return null;
}

/** "1 transaction", "12 transactions". */
export function transactionCount(count: number): string {
  return `${formatCount(count)} ${count === 1 ? 'transaction' : 'transactions'}`;
}
