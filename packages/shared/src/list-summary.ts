import Big from 'big.js';

/** Base-currency amounts of a split are rounded to at least this many decimals. */
const MIN_REF_DECIMALS = 2;

export interface SplitPart {
  categoryId: string | null;
  amount: string;
}

/**
 * Shares the base-currency value of a split transaction between its splits in proportion to their amounts. Every
 * part but the last is rounded, and the last takes the remainder, so the parts always add up to `refAmount`.
 */
export function allocateRefAmount(refAmount: string, amount: string, parts: SplitPart[]): string[] {
  const total = new Big(refAmount);
  const decimals = Math.max(MIN_REF_DECIMALS, refAmount.split('.')[1]?.length ?? 0);
  let allocated = new Big(0);
  return parts.map((part, index) => {
    const share =
      index === parts.length - 1
        ? total.minus(allocated)
        : total.times(part.amount).div(amount).round(decimals, Big.roundHalfUp);
    allocated = allocated.plus(share);
    return share.toFixed();
  });
}

/** What a transaction list row contributes to the list summary. */
export interface SummaryRow {
  type: 'income' | 'expense';
  /** The unsigned value in the base currency. */
  refAmount: string;
  /** The unsigned value in the account's currency; the base of the split proportions. */
  amount: string;
  /** Both legs of a transfer share it. */
  transferId: string | null;
  /** Empty unless the transaction is divided between categories. */
  splits: SplitPart[];
}

/** The figures of a transaction list, as decimal strings in the base currency. */
export interface ListSummary {
  /** Transactions, a transfer counting once. */
  count: number;
  income: string;
  expense: string;
  /** Income minus expense. */
  net: string;
  /** The value of the transfers, each counted once; they are not part of income, expense or net. */
  transfers: string;
}

/**
 * Sums the rows of a list. A transfer counts once, in `transfers`, however many of its legs are listed, and never in
 * income, expense or net. With `categoryIds` (the category filter and its subcategories) a split transaction counts
 * only the shares of its splits in those categories;
 * a null among them takes the shares without a category.
 */
export function summarizeList(rows: SummaryRow[], options: { categoryIds?: (string | null)[] } = {}): ListSummary {
  const { categoryIds } = options;
  const seenTransfers = new Set<string>();
  let count = 0;
  let income = new Big(0);
  let expense = new Big(0);
  let transfers = new Big(0);

  for (const row of rows) {
    if (row.transferId) {
      if (seenTransfers.has(row.transferId)) continue;
      seenTransfers.add(row.transferId);
      count += 1;
      transfers = transfers.plus(row.refAmount);
      continue;
    }
    count += 1;
    let value = new Big(row.refAmount);
    if (categoryIds && row.splits.length > 0) {
      const shares = allocateRefAmount(row.refAmount, row.amount, row.splits);
      value = row.splits.reduce(
        (sum, part, i) => (categoryIds.includes(part.categoryId) ? sum.plus(shares[i]!) : sum),
        new Big(0),
      );
    }
    if (row.type === 'income') income = income.plus(value);
    else expense = expense.plus(value);
  }

  return {
    count,
    income: income.toFixed(),
    expense: expense.toFixed(),
    net: income.minus(expense).toFixed(),
    transfers: transfers.toFixed(),
  };
}
