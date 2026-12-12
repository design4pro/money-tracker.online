import Big from 'big.js';
import { AMOUNT_BOX, Money } from '~/components/money';

import { descendantIds, NO_ID, reportSummary, summarizeList } from '@mt/shared';
import type { CategoryDto, ListSummary, TransactionDto, TransactionFilters } from '@mt/shared';

/**
 * The summary of the ticked rows among the loaded ones, by the same rules as the list's own summary: a transfer
 * counts once, and under a category filter a split counts only its share in the categories filtered for. Under a
 * report figure it totals what the ticked rows add to that figure.
 */
export function summaryOfSelected(
  items: TransactionDto[],
  selected: ReadonlySet<string>,
  filters: Pick<TransactionFilters, 'categoryId' | 'categoryOnly' | 'measure' | 'netPeriod'>,
  categories: CategoryDto[],
): ListSummary {
  const { categoryId, categoryOnly, measure, netPeriod } = filters;
  const ticked = items.filter((item) => selected.has(item.id));
  if (measure) {
    const parts = ticked.flatMap((item) =>
      (item.reportParts ?? []).map((part) => ({ ...part, transactionId: item.id })),
    );
    return reportSummary(parts, measure, netPeriod);
  }
  const categoryIds = !categoryId
    ? undefined
    : categoryId === NO_ID
      ? [null]
      : [categoryId, ...(categoryOnly ? [] : descendantIds(categoryId, categories))];
  return summarizeList(ticked, { categoryIds });
}

/** A labelled amount in a box of fixed width (`AMOUNT_BOX`), so Hide amounts never changes where the line wraps. */
function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="w-40">
      <div className="text-caption text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

/**
 * The block above the transactions table: how many there are and what they add up to, in the base currency. The
 * count and each figure keep a width that does not depend on the amount, so the line wraps the same with amounts
 * hidden or shown, two figures to a row on a phone. `selected` says the figures are those of the ticked rows rather
 * than of the whole list.
 */
export function ListSummaryLine({
  summary,
  currency,
  selected = false,
}: {
  summary: ListSummary;
  currency: string;
  selected?: boolean;
}) {
  return (
    <div className="@container mb-3">
      <div role="group" aria-label="List summary" className="flex flex-wrap items-end gap-x-4 gap-y-2 text-sm">
        <span className="w-full py-0.5 font-medium @3xl:w-auto">
          {summary.count} {summary.count === 1 ? 'transaction' : 'transactions'}
          {selected && ' selected'}
        </span>
        <Figure label="Income">
          <Money amount={summary.income} currency={currency} flow="in" fit={AMOUNT_BOX} />
        </Figure>
        <Figure label="Expense">
          <Money amount={summary.expense} currency={currency} flow="out" fit={AMOUNT_BOX} />
        </Figure>
        <Figure label="Net">
          <Money amount={summary.net} currency={currency} change fit={AMOUNT_BOX} />
        </Figure>
        {!new Big(summary.transfers).eq(0) && (
          <Figure label="Transfers">
            <Money amount={summary.transfers} currency={currency} fit={AMOUNT_BOX} />
          </Figure>
        )}
      </div>
    </div>
  );
}
