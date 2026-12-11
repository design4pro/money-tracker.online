import type { TransactionDto, TransactionFilters, TransactionGroupDto } from '@mt/shared';

/** A transfer with its sending (`from`) and receiving (`to`) leg; a leg that is not in the list is `null`. */
export interface TransferItem {
  kind: 'transfer';
  id: string;
  time: string;
  from: TransactionDto | null;
  to: TransactionDto | null;
}

/**
 * The members of a transaction group that are in the list, in its order. `group` is the group as the groups list has
 * it, so its count, dates and net are those of the whole group, however many members are here.
 */
export interface GroupItem {
  kind: 'group';
  group: TransactionGroupDto;
  members: TransactionDto[];
}

export type DisplayItem = { kind: 'transaction'; transaction: TransactionDto } | TransferItem | GroupItem;

/**
 * The lines of a transaction list, in its order (newest first). The members of a group make one item, placed where the
 * first (newest) of them is, transfer legs included. The two legs of any other transfer make one item, placed where
 * its first leg is. A member whose group is not in `groups` stands on its own, so an empty `groups` makes no group item.
 */
export function displayItems(transactions: TransactionDto[], groups: TransactionGroupDto[]): DisplayItem[] {
  const items: DisplayItem[] = [];
  const transfers = new Map<string, TransferItem>();
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const groupItems = new Map<string, GroupItem>();
  for (const transaction of transactions) {
    const group = transaction.groupId ? groupsById.get(transaction.groupId) : undefined;
    if (group) {
      let item = groupItems.get(group.id);
      if (!item) {
        item = { kind: 'group', group, members: [] };
        groupItems.set(group.id, item);
        items.push(item);
      }
      item.members.push(transaction);
      continue;
    }
    const { transferId } = transaction;
    if (!transferId) {
      items.push({ kind: 'transaction', transaction });
      continue;
    }
    let transfer = transfers.get(transferId);
    if (!transfer) {
      transfer = { kind: 'transfer', id: transferId, time: transaction.time, from: null, to: null };
      transfers.set(transferId, transfer);
      items.push(transfer);
    }
    if (transaction.type === 'expense') transfer.from = transaction;
    else transfer.to = transaction;
  }
  return items;
}

/**
 * Whether the transactions list shows a group as one row: with no filter, or only a date range. Any other filter, and
 * the trash view, ask about single transactions, so every member is listed.
 */
export function showsGroupRows(filters: TransactionFilters): boolean {
  return Object.entries(filters).every(([key, value]) => value === undefined || key === 'from' || key === 'to');
}
