import { Bar, CashFlowTable, chartMonths } from '~/components/cash-flow-table';
import { SpendingStructure, TrendChart } from '~/components/charts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { monthLabel } from '~/lib/months';
import { barPercent, toSlices } from '~/lib/shares';
import { cn } from '~/lib/utils';

import { categoryPath } from '@mt/shared';
import type { CategoryDto, OverviewDto } from '@mt/shared';

/** Category names by id, with "No category" for spending without one. */
export function categoryName(categories: CategoryDto[]) {
  return (categoryId: string | null) => (categoryId ? categoryPath(categoryId, categories) : 'No category');
}

/** Income and expenses of the overview's months: a chart, then the same figures as a table. */
export function CashFlowCard({
  overview,
  title,
  className,
  chartClassName,
}: {
  overview: OverviewDto;
  title: string;
  className?: string;
  /** Passed to the chart, to give it more height where the card spans the page. */
  chartClassName?: string;
}) {
  const currency = overview.currencyCode ?? '';

  return (
    <Card variant="layer" aria-labelledby="trend" className={cn('min-w-0', className)}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="trend" className="text-lg">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="@container grid grid-cols-[minmax(0,1fr)] gap-6">
        <TrendChart months={chartMonths(overview.trend)} currency={currency} className={chartClassName} />
        <CashFlowTable overview={overview} currency={currency} worthAndBars />
      </CardContent>
    </Card>
  );
}

/**
 * Spending by category in the overview's month: a chart and the same figures as a table. They stack, and sit side by
 * side once the card is 80rem wide, so neither stretches across a wide screen.
 */
export function SpendingCard({
  overview,
  categories,
  className,
}: {
  overview: OverviewDto;
  categories: CategoryDto[];
  className?: string;
}) {
  const currency = overview.currencyCode ?? '';
  const topSpending = overview.byCategory[0]?.amount ?? '0';
  const name = categoryName(categories);
  const slices = toSlices(
    overview.byCategory.map((row) => ({
      key: row.categoryId ?? 'none',
      label: name(row.categoryId),
      amount: row.amount,
    })),
  );

  return (
    <Card variant="layer" aria-labelledby="by-category" className={cn('@container/spending min-w-0', className)}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="by-category" className="text-lg">
          Spending by category in {monthLabel(overview.month)}
        </CardTitle>
      </CardHeader>
      <CardContent className="@container grid grid-cols-[minmax(0,1fr)] gap-6 @7xl/spending:grid-cols-2 @7xl/spending:items-start @7xl/spending:gap-x-10">
        {overview.byCategory.length === 0 ? (
          <p className="text-muted-foreground">No spending this month.</p>
        ) : (
          <>
            <SpendingStructure slices={slices} currency={currency} />
            {/*
              Fixed widths (table-fixed), so showing or hiding amounts moves nothing. The bar takes the free width and
              sits next to its amount; below 36rem the bar goes and the category takes the free width. The amount's
              column has room for 11 digits at the 12px floor of `fit`.
            */}
            <Table aria-label="Spending by category" className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="w-56 @max-xl:w-auto">
                    Category
                  </TableHead>
                  <TableHead scope="col" className="@max-xl:hidden">
                    Share of the largest
                  </TableHead>
                  <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                    Spent
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.byCategory.map((row) => (
                  <TableRow key={row.categoryId ?? 'none'}>
                    {/* Like the legend: one line with "…" from 768px, two lines on a phone, which has no tooltip. */}
                    <TableCell title={name(row.categoryId)}>
                      <span className="block truncate max-md:line-clamp-2 max-md:whitespace-normal max-md:wrap-break-word">
                        {name(row.categoryId)}
                      </span>
                    </TableCell>
                    <TableCell className="@max-xl:hidden">
                      <Bar percent={barPercent(row.amount, topSpending)} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Money amount={row.amount} currency={currency} fit={AMOUNT_BOX} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </CardContent>
    </Card>
  );
}
