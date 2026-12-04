import { categoryName } from '~/components/analytics-cards';
import { ChartSwatch, shareText, SpendingRing } from '~/components/charts';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { sumDecimals } from '~/lib/dashboard-figures';
import { monthLabel } from '~/lib/months';
import { toSlices } from '~/lib/shares';

import type { CategoryDto, OverviewDto } from '@mt/shared';

/** Classes of the table's list layout, below a 21rem table: two lines per category, the amount on the second. */
const LIST = '@max-[21rem]:p-0';

/**
 * Expenses structure: the chosen month's total spending, a ring of the six largest categories and "Other", and the
 * same slices as a table with each one's share and amount. The table's swatches stand in for a legend. The ring sits
 * above the table, and beside it once the card is 80rem wide.
 */
export function ExpensesStructureWidget({
  overview,
  categories,
}: {
  overview: OverviewDto;
  categories: CategoryDto[];
}) {
  const currency = overview.currencyCode ?? '';
  const name = categoryName(categories);
  const total = sumDecimals(overview.byCategory.map((row) => row.amount));
  const slices = toSlices(
    overview.byCategory.map((row) => ({
      key: row.categoryId ?? 'none',
      label: name(row.categoryId),
      amount: row.amount,
    })),
  );

  return (
    <WidgetCard
      id="expenses-structure"
      title="Expenses structure"
      className="@container/expenses"
      action={<WidgetLink to="/analytics" search={{ month: overview.month }} label="Open analytics" />}
    >
      {overview.byCategory.length === 0 ? (
        <p className="text-sm text-muted-foreground">No spending this month.</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @7xl/expenses:grid-cols-[auto_minmax(0,1fr)] @7xl/expenses:items-start @7xl/expenses:gap-x-10">
          <div className="grid content-start gap-6">
            {/* The total's line has a fixed height and its box is the column's width, as on the other widgets. */}
            <div>
              <p className="text-sm text-muted-foreground">{monthLabel(overview.month)}</p>
              <p className="@container text-3xl leading-9 font-semibold">
                <Money amount={total} currency={currency} fit="100cqi" fitMin="14px" />
              </p>
            </div>
            {/*
              The centre repeats the headline for the eye, so screen readers skip it. Its amount has a 6rem box with
              room for two lines, centred in the ring's hole: a long amount shrinks, and breaks after its currency code,
              but the box keeps its size and "Total" its place, amounts shown or hidden.
            */}
            <SpendingRing slices={slices} className="size-44 justify-self-center @7xl/expenses:justify-self-start">
              <span className="text-caption text-muted-foreground">Total</span>
              <span className="@container flex h-10 w-24 flex-col justify-center text-sm leading-5 font-semibold">
                <Money
                  amount={total}
                  currency={currency}
                  fit="100cqi"
                  fitMin="8px"
                  wrap
                  className="block text-center"
                />
              </span>
            </SpendingRing>
          </div>
          {/*
            Fixed widths (table-fixed), so hiding amounts moves nothing. The category takes the free width. Below a
            21rem table (a phone) the amount's column would leave the category no room, so each category takes two
            lines: the swatch, the name and the share, then the amount under them in a box as wide as the row.
          */}
          <div className="@container min-w-0 @7xl/expenses:max-w-3xl">
            <Table aria-label="Spending by category" className="table-fixed @max-[21rem]:block">
              <TableHeader className="@max-[21rem]:sr-only">
                <TableRow>
                  <TableHead scope="col">Category</TableHead>
                  <TableHead scope="col" className="w-16 text-right">
                    Share
                  </TableHead>
                  <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                    Spent
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="@max-[21rem]:block">
                {slices.map((slice) => (
                  <TableRow
                    key={slice.key}
                    className="@max-[21rem]:grid @max-[21rem]:grid-cols-[minmax(0,1fr)_auto] @max-[21rem]:gap-x-3 @max-[21rem]:gap-y-0.5 @max-[21rem]:px-2 @max-[21rem]:py-2"
                  >
                    <TableHead
                      scope="row"
                      title={slice.label}
                      className={`font-normal ${LIST} @max-[21rem]:col-start-1 @max-[21rem]:row-start-1 @max-[21rem]:h-auto`}
                    >
                      <span className="grid grid-cols-[0.75rem_minmax(0,1fr)] items-center gap-2">
                        <ChartSwatch series={slice.series} />
                        {/* One line with "…" from 768px, two lines on a phone, which has no tooltip. */}
                        <span className="truncate max-md:line-clamp-2 max-md:whitespace-normal max-md:wrap-break-word">
                          {slice.label}
                        </span>
                      </span>
                    </TableHead>
                    <TableCell
                      className={`text-right tabular-nums text-muted-foreground ${LIST} @max-[21rem]:col-start-2 @max-[21rem]:row-start-1`}
                    >
                      {shareText(slice)}
                    </TableCell>
                    <TableCell className={`text-right ${LIST} @max-[21rem]:col-span-2 @max-[21rem]:row-start-2`}>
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
