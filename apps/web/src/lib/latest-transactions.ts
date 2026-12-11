import { displayItems, type DisplayItem } from '~/lib/display-items';

import type { TransactionDto, TransactionGroupDto, TransactionPageDto } from '@mt/shared';

/**
 * The first `count` lines of a transaction list, in its order: a transaction, a transfer or a group. The cut is taken
 * after grouping, so a group of any size is one of the lines.
 */
export function latestItems(
  transactions: TransactionDto[],
  groups: TransactionGroupDto[],
  count: number,
): DisplayItem[] {
  return displayItems(transactions, groups).slice(0, count);
}

/**
 * The most pages read past the first. Ten pages of 50 get past one group of the largest size, 500 transactions; with
 * several large groups the widget may still have fewer lines.
 */
const MAX_MORE_PAGES = 10;

/** The rows `displayItems` needs to make this line again: of a group, one member is enough. */
function rowsOf(item: DisplayItem): (TransactionDto | null)[] {
  if (item.kind === 'transaction') return [item.transaction];
  if (item.kind === 'transfer') return [item.from, item.to];
  return item.members.slice(0, 1);
}

/**
 * The transactions that make `count` lines, in list order. It reads the first page, and the pages after it while the
 * lines are still short, which happens when a large group holds most of a page. A page that cannot be read ends the
 * reading.
 */
export async function latestTransactions(
  first: TransactionPageDto,
  nextPage: (cursor: string) => Promise<TransactionPageDto>,
  groups: TransactionGroupDto[],
  count: number,
): Promise<TransactionDto[]> {
  const rows = [...first.items];
  let cursor = first.nextCursor;
  for (let read = 0; cursor && read < MAX_MORE_PAGES && latestItems(rows, groups, count).length < count; read += 1) {
    const page = await nextPage(cursor).catch(() => null);
    if (!page) break;
    rows.push(...page.items);
    cursor = page.nextCursor;
  }
  const shown = new Set(latestItems(rows, groups, count).flatMap(rowsOf));
  return rows.filter((row) => shown.has(row));
}
