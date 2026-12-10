import { Bar, CashFlowTable } from '~/components/cash-flow-table';
import { SpendingStructure, TrendChart } from '~/components/charts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { monthLabel } from '~/lib/months';
import { formatRange, labelPeriods } from '~/lib/report-range';
import { barPercent, toSlices } from '~/lib/shares';
import { cn } from '~/lib/utils';

import { categoryPath } from '@mt/shared';
import type { CashFlowDto, CategoryDto, OverviewDto } from '@mt/shared';

/** Category names by id, with "No category" for spending without one. */
export function categoryName(categories: CategoryDto[]) {
  return (categoryId: string | null) => (categoryId ? categoryPath(categoryId, categories) : 'No category');
}

/** The grouping as the table's first column names it. */
const PERIOD = { day: 'Day', week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' } as const;

/** Income and expenses per period of a report range: a chart, then the same figures as a table. */
export function CashFlowCard({ cashFlow }: { cashFlow: CashFlowDto }) {
  const currency = cashFlow.currencyCode ?? '';
  // The Analytics page offers no grouping by day.
  const period = PERIOD[cashFlow.granularity] as Exclude<(typeof PERIOD)[keyof typeof PERIOD], 'Day'>;
  const periods = labelPeriods(cashFlow);

  return (
    <Card variant="layer" aria-labelledby="cash-flow-title" className="min-w-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="cash-flow-title" className="text-lg">
          Cash flow
        </CardTitle>
        <CardDescription>{formatRange(cashFlow)}</CardDescription>
      </CardHeader>
      <CardContent className="@container grid grid-cols-[minmax(0,1fr)] gap-6">
        {/* The card spans the page, so the chart gets more height to keep its bars from looking flat. */}
        <TrendChart
          periods={periods.map((p) => ({ ...p, label: p.axisLabel }))}
          currency={currency}
          label={`Income and expenses by ${period.toLowerCase()} chart`}
          className="md:h-72"
        />
        <CashFlowTable rows={periods} currency={currency} period={period} bars />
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
