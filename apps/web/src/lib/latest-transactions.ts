import type { TransactionDto } from '@mt/shared';

/**
 * One line of the latest transactions: a transaction, or a transfer with its sending (`from`) and receiving (`to`)
 * leg. A transfer whose other leg is not in the list has only the leg that is.
 */
export type LatestItem =
  | { kind: 'transaction'; transaction: TransactionDto }
  | { kind: 'transfer'; id: string; time: string; from: TransactionDto | null; to: TransactionDto | null };

/**
 * The first `count` lines of a transaction list, in its order. The two legs of a transfer make one line, placed where
 * its first leg is.
 */
export function latestItems(transactions: TransactionDto[], count: number): LatestItem[] {
  const items: LatestItem[] = [];
  const transfers = new Map<string, Extract<LatestItem, { kind: 'transfer' }>>();
  for (const transaction of transactions) {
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
  return items.slice(0, count);
}
