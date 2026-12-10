import Big from 'big.js';
import type { ReactNode } from 'react';
import { categoryName } from '~/components/analytics-cards';
import { ChartSwatch, SpendingRing } from '~/components/charts';
import { SpendingChangeBadge } from '~/components/dashboard/spending-change';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { sumDecimals } from '~/lib/dashboard-figures';
import { monthLabel } from '~/lib/months';
import { formatRange } from '~/lib/report-range';
import { MAX_SLICES, shareText, toSlices } from '~/lib/shares';

import type { CategoryDto, OverviewDto, SpendingByCategoryDto, SpendingByCategoryRangeDto } from '@mt/shared';

/**
 * Classes of the table's list layout, two lines per category: the swatch, the name and the share, then the badge and
 * the amount. It starts below a 21rem table, or below a 34rem table when the comparison column is there, since
 * four fixed columns leave the name under 4rem in a card as wide as one dashboard column. Literal, so Tailwind finds
 * them.
 */
const LAYOUT = {
  plain: {
    list: '@max-[21rem]:p-0',
    block: '@max-[21rem]:block',
    hidden: '@max-[21rem]:sr-only',
    row: '@max-[21rem]:grid @max-[21rem]:grid-cols-[minmax(0,1fr)_auto] @max-[21rem]:gap-x-3 @max-[21rem]:gap-y-0.5 @max-[21rem]:px-2 @max-[21rem]:py-2',
    name: '@max-[21rem]:col-start-1 @max-[21rem]:row-start-1 @max-[21rem]:h-auto',
    share: '@max-[21rem]:col-start-2 @max-[21rem]:row-start-1',
    badge: '@max-[21rem]:col-start-1 @max-[21rem]:row-start-2 @max-[21rem]:text-left',
    amount: '@max-[21rem]:col-start-2 @max-[21rem]:row-start-2',
    amountAlone: '@max-[21rem]:col-span-2 @max-[21rem]:row-start-2',
  },
  compared: {
    list: '@max-[34rem]:p-0',
    block: '@max-[34rem]:block',
    hidden: '@max-[34rem]:sr-only',
    row: '@max-[34rem]:grid @max-[34rem]:grid-cols-[minmax(0,1fr)_10rem] @max-[34rem]:gap-x-3 @max-[34rem]:gap-y-0.5 @max-[34rem]:px-2 @max-[34rem]:py-2',
    name: '@max-[34rem]:col-start-1 @max-[34rem]:row-start-1 @max-[34rem]:h-auto',
    share: '@max-[34rem]:col-start-2 @max-[34rem]:row-start-1',
    badge: '@max-[34rem]:col-start-1 @max-[34rem]:row-start-2 @max-[34rem]:text-left',
    amount: '@max-[34rem]:col-start-2 @max-[34rem]:row-start-2',
    amountAlone: '@max-[34rem]:col-span-2 @max-[34rem]:row-start-2',
  },
};

/**
 * Expenses structure: the chosen month's total spending, a ring of the six largest categories and "Other", and the
 * same slices as a table with each one's share and amount. On the Dashboard the card spans two columns from 3 columns
 * on and keeps its own height (`self-start`).
 *
 * With `comparison` (the same month and the one before, from the same net-spending rule as the overview) each row has
 * a "vs last month" badge and the total one beside it. Without it (null: it could not be loaded) the column and the
 * badge are left out.
 */
export function ExpensesStructureWidget({
  overview,
  categories,
  comparison,
}: {
  overview: OverviewDto;
  categories: CategoryDto[];
  comparison: SpendingByCategoryDto | null;
}) {
  return (
    <ExpensesStructure
      rows={overview.byCategory}
      total={sumDecimals(overview.byCategory.map((row) => row.amount))}
      comparison={
        comparison && {
          categories: comparison.categories,
          total: comparison.previousTotal,
          column: 'vs last month',
          caption: 'vs previous month',
          label: 'Total against the previous month',
        }
      }
      currency={overview.currencyCode ?? ''}
      categories={categories}
      period={monthLabel(overview.month)}
      empty="No spending this month."
      action={<WidgetLink to="/analytics" search={{ month: overview.month }} label="Open analytics" />}
    />
  );
}

/** Expenses structure for a report range, compared with its previous range, as Analytics shows it. */
export function ExpensesStructureRange({
  spending,
  categories,
}: {
  spending: SpendingByCategoryRangeDto;
  categories: CategoryDto[];
}) {
  return (
    <ExpensesStructure
      // A category spent on only in the previous range counts in that range's total, with no row of its own.
      rows={spending.categories.filter((row) => new Big(row.amount).gt(0))}
      total={spending.total}
      comparison={{
        categories: spending.categories,
        total: spending.previousTotal,
        column: 'vs previous',
        caption: `vs ${formatRange({ from: spending.previousFrom, to: spending.previousTo })}`,
        label: 'Total against the previous range',
      }}
      currency={spending.currencyCode ?? ''}
      categories={categories}
      period={formatRange(spending)}
      empty="No spending in this range."
    />
  );
}

/** What the figures are compared with, and the words for it. */
interface Comparison {
  categories: { categoryId: string | null; previousAmount: string }[];
  total: string;
  /** The table column's heading. */
  column: string;
  /** Beside the total's badge. */
  caption: string;
  /** The accessible name of the total's badge and caption. */
  label: string;
}

/**
 * The card both pages share. The total and the ring sit above the table, and beside it from a 44rem card (a 42rem
 * panel, where Net worth goes side by side too), in two equal columns as on Net worth, so where the two widgets span
 * the same columns their tables line up. From an 80rem card the total and the ring keep a 20rem column and the table
 * stops at 48rem, so each name stays near its figures. "Other" compares with the sum of its categories' previous
 * amounts.
 */
function ExpensesStructure({
  rows,
  total,
  comparison,
  currency,
  categories,
  period,
  empty,
  action,
}: {
  /** The categories with spending, largest first. */
  rows: { categoryId: string | null; amount: string }[];
  total: string;
  comparison: Comparison | null;
  currency: string;
  categories: CategoryDto[];
  /** The days the figures cover, above the total. */
  period: string;
  empty: string;
  action?: ReactNode;
}) {
  const name = categoryName(categories);
  const slices = toSlices(
    rows.map((row) => ({ key: row.categoryId ?? 'none', label: name(row.categoryId), amount: row.amount })),
  );
  // The previous amount of each slice; the categories grouped into "Other" add up.
  const previousOf = new Map((comparison?.categories ?? []).map((row) => [row.categoryId, row.previousAmount]));
  const previousByKey = new Map<string, string[]>();
  rows.forEach((row, i) => {
    const key = i < MAX_SLICES ? (row.categoryId ?? 'none') : 'other';
    previousByKey.set(key, [...(previousByKey.get(key) ?? []), previousOf.get(row.categoryId) ?? '0']);
  });
  const previous = (key: string) => sumDecimals(previousByKey.get(key) ?? []);
  const compare = comparison !== null;
  const layout = compare ? LAYOUT.compared : LAYOUT.plain;

  return (
    <WidgetCard id="expenses-structure" title="Expenses structure" className="@container/expenses" action={action}>
      {rows.length === 0 ? (
        <WidgetEmpty>{empty}</WidgetEmpty>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @min-[44rem]/expenses:grid-cols-2 @min-[44rem]/expenses:items-start @min-[44rem]/expenses:gap-x-10 @7xl/expenses:grid-cols-[20rem_minmax(0,1fr)]">
          <div className="grid content-start gap-6">
            {/* The total's line has a fixed height and its box is the column's width, as on the other widgets. */}
            <div>
              <p className="text-sm text-muted-foreground">{period}</p>
              <p className="@container text-3xl leading-9 font-semibold">
                <Money amount={total} currency={currency} fit="100cqi" fitMin="14px" />
              </p>
              {comparison && (
                <div
                  role="group"
                  aria-label={comparison.label}
                  className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <SpendingChangeBadge current={total} previous={comparison.total} none={false} />
                  <span className="text-caption text-muted-foreground">{comparison.caption}</span>
                </div>
              )}
            </div>
            {/*
              The centre repeats the headline for the eye, so screen readers skip it. Its amount has a 7rem box with
              room for two lines, inside the ring's hole: a long amount shrinks, never below 10px, and breaks after its
              currency code, but the box keeps its size and "Total" its place, amounts shown or hidden. Up to 12
              digits fit: the digits' line of "987,654,321,098.76" is about 102px at 10px, in a 112px box.
            */}
            <SpendingRing
              slices={slices}
              className="size-48 justify-self-center @min-[44rem]/expenses:justify-self-start"
            >
              <span className="text-caption text-muted-foreground">Total</span>
              <span className="@container flex h-10 w-28 flex-col justify-center text-sm leading-5 font-semibold">
                <Money
                  amount={total}
                  currency={currency}
                  fit="100cqi"
                  fitMin="10px"
                  wrap
                  className="block text-center"
                />
              </span>
            </SpendingRing>
          </div>
          {/*
            Fixed widths (table-fixed), so hiding amounts moves nothing. The category takes the free width. Below a
            21rem table (a phone), or a 34rem table with the comparison column, the fixed columns would leave the
            category no room, so each category takes two lines: the swatch, the name and the share, then the badge and
            the amount under them in a box as wide as the row.
          */}
          <div className="@container min-w-0 @7xl/expenses:max-w-3xl">
            <Table aria-label="Spending by category" className={`table-fixed ${layout.block}`}>
              <TableHeader className={layout.hidden}>
                <TableRow>
                  <TableHead scope="col">Category</TableHead>
                  <TableHead scope="col" className="w-16 text-right">
                    Share
                  </TableHead>
                  {comparison && (
                    <TableHead scope="col" className="w-20 text-right">
                      {comparison.column}
                    </TableHead>
                  )}
                  <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                    Spent
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={layout.block}>
                {slices.map((slice) => (
                  <TableRow key={slice.key} className={layout.row}>
                    <TableHead scope="row" title={slice.label} className={`font-normal ${layout.list} ${layout.name}`}>
                      <span className="grid grid-cols-[0.75rem_minmax(0,1fr)] items-center gap-2">
                        <ChartSwatch series={slice.series} />
                        {/* One line with "…" from 768px, two lines on a phone, which has no tooltip. */}
                        <span className="truncate max-md:line-clamp-2 max-md:whitespace-normal max-md:wrap-break-word">
                          {slice.label}
                        </span>
                      </span>
                    </TableHead>
                    <TableCell
                      className={`text-right tabular-nums text-muted-foreground ${layout.list} ${layout.share}`}
                    >
                      {shareText(slice)}
                    </TableCell>
                    {compare && (
                      <TableCell className={`text-right ${layout.list} ${layout.badge}`}>
                        <SpendingChangeBadge current={slice.amount} previous={previous(slice.key)} />
                      </TableCell>
                    )}
                    <TableCell className={`text-right ${layout.list} ${compare ? layout.amount : layout.amountAlone}`}>
                      <Money amount={slice.amount} currency={currency} fit={AMOUNT_BOX} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </WidgetCard>
  );
}
