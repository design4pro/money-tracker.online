import { displayItems, type DisplayItem, type GroupItem } from '~/lib/display-items';

import type { TransactionDto } from '@mt/shared';

/** One line of the latest transactions: a transaction or a transfer. */
export type LatestItem = Exclude<DisplayItem, GroupItem>;

/** The first `count` lines of a transaction list, in its order, with no group collapsed. */
export function latestItems(transactions: TransactionDto[], count: number): LatestItem[] {
  // Without a groups list `displayItems` makes no group item.
  return (displayItems(transactions, []) as LatestItem[]).slice(0, count);
}
