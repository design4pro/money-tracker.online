import { SpendingStructure, TrendChart } from '~/components/charts';
import { Money } from '~/components/money';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { DISPLAY_LOCALE, formatDate } from '~/lib/format';
import { monthLabel } from '~/lib/months';
import { barPercent, largest, toSlices } from '~/lib/shares';
import { cn } from '~/lib/utils';

import { categoryPath } from '@mt/shared';
import type { CategoryDto, OverviewDto, TransactionDto } from '@mt/shared';

/**
 * A bar whose meaning is always written next to it; the bar itself is decoration for sighted users. The track is
 * `fill`, which shows on both zebra rows in both modes.
 */
function Bar({ percent, color = 'bg-primary' }: { percent: number; color?: string }) {
  return (
    <span aria-hidden="true" className="my-1 block h-2 w-full rounded bg-fill">
      <span className={`block h-2 rounded ${color}`} style={{ width: `${percent}%` }} />
    </span>
  );
}

/** The second line of a month in the list layout: quieter, smaller figures. */
const MONTH_DETAIL = 'text-right @max-md:row-start-2 @max-md:p-0 @max-md:text-caption @max-md:text-muted-foreground';

/** Category names by id, with "No category" for spending without one. */
function categoryName(categories: CategoryDto[]) {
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
  const trendMax = largest(overview.trend.flatMap((m) => [m.income, m.expense]));
  const worthOf = new Map(overview.netWorthTrend.map((m) => [m.month, m.netWorth]));
  const chartMonths = overview.trend.map((m) => ({
    ...m,
    label: new Intl.DateTimeFormat(DISPLAY_LOCALE, { month: 'short', timeZone: 'UTC' }).format(
      new Date(`${m.month}-01T00:00:00Z`),
    ),
  }));

  return (
    <Card variant="layer" aria-labelledby="trend" className={cn('min-w-0', className)}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="trend" className="text-lg">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="@container grid grid-cols-[minmax(0,1fr)] gap-6">
        <TrendChart months={chartMonths} currency={currency} className={chartClassName} />
        {/* Below 28rem each month becomes two lines: month and net, then money in and out. */}
        <Table aria-label="Income and expenses by month" className="@max-md:block">
          <TableHeader className="@max-md:hidden">
            <TableRow>
              <TableHead scope="col">Month</TableHead>
              <TableHead scope="col" className="text-right">
                Income
              </TableHead>
              <TableHead scope="col" className="text-right">
                Expenses
              </TableHead>
              <TableHead scope="col" className="text-right">
                Net
              </TableHead>
              <TableHead scope="col" className="text-right @max-2xl:hidden">
                Net worth at month end
              </TableHead>
              <TableHead scope="col" className="w-1/4 @max-4xl:hidden">
                Income and expenses
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="@max-md:block">
            {[...overview.trend].reverse().map((m) => (
              <TableRow
                key={m.month}
                className="@max-md:grid @max-md:grid-cols-[minmax(0,1fr)_auto] @max-md:gap-x-3 @max-md:py-2"
              >
                <TableHead scope="row" className="@max-md:col-start-1 @max-md:row-start-1 @max-md:h-auto @max-md:p-0">
                  {monthLabel(m.month)}
                </TableHead>
                <TableCell className={`${MONTH_DETAIL} @max-md:col-start-1 @max-md:text-left`}>
                  <span className="hidden @max-md:inline">In </span>
                  <Money amount={m.income} currency={currency} />
                </TableCell>
                <TableCell className={`${MONTH_DETAIL} @max-md:col-start-2`}>
                  <span className="hidden @max-md:inline">Out </span>
                  <Money amount={m.expense} currency={currency} />
                </TableCell>
                <TableCell className="text-right @max-md:col-start-2 @max-md:row-start-1 @max-md:p-0">
                  <Money amount={m.net} currency={currency} change />
                </TableCell>
                <TableCell className="text-right @max-2xl:hidden">
                  <Money amount={worthOf.get(m.month) ?? '0'} currency={currency} />
                </TableCell>
                <TableCell className="@max-4xl:hidden">
                  <Bar percent={barPercent(m.income, trendMax)} color="bg-chart-income" />
                  <Bar percent={barPercent(m.expense, trendMax)} color="bg-chart-expense" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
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
            <Table aria-label="Spending by category">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Category</TableHead>
                  <TableHead scope="col" className="w-1/3 @max-xl:hidden">
                    Share of the largest
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Spent
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.byCategory.map((row) => (
                  <TableRow key={row.categoryId ?? 'none'}>
                    <TableCell className="max-w-0 truncate">{name(row.categoryId)}</TableCell>
                    <TableCell className="@max-xl:hidden">
                      <Bar percent={barPercent(row.amount, topSpending)} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Money amount={row.amount} currency={currency} />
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

/** Figures of one month: net worth, income and spending, spending by category and the recent months. */
export function DashboardView({
  overview,
  categories,
  recent,
}: {
  overview: OverviewDto;
  categories: CategoryDto[];
  recent: TransactionDto[];
}) {
  const currency = overview.currencyCode ?? '';
  const { totals } = overview;
  const name = categoryName(categories);

  return (
    <>
      <section aria-label="Summary" className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Net worth', amount: overview.netWorth },
          { label: 'Income', amount: totals.income },
          { label: 'Expenses', amount: totals.expense },
          { label: 'Net result', amount: totals.net, change: true },
        ].map(({ label, amount, change }) => (
          <Card key={label} variant="layer" role="group" aria-label={label} className="@container min-w-0">
            <CardHeader>
              <p className="text-sm text-muted-foreground">{label}</p>
            </CardHeader>
            {/* The figure scales with the card, so seven-digit amounts with a currency code still fit on one line. */}
            <CardContent className="text-[clamp(1.125rem,8cqi,1.75rem)] leading-tight font-semibold">
              <Money amount={amount} currency={currency} change={change} />
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <CashFlowCard overview={overview} title={`Last ${overview.trend.length} months`} className="lg:col-span-2" />

        <Card variant="layer" aria-labelledby="recent" className="min-w-0">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} id="recent" className="text-lg">
              Recent transactions
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">No transactions yet.</p>
            ) : (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm">
                {recent.map((t) => (
                  <li key={t.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{t.note ?? name(t.categoryId)}</span>
                      <time dateTime={t.time} className="text-caption text-muted-foreground">
                        {formatDate(t.time)}
                      </time>
                    </span>
                    <Money
                      amount={t.amount}
                      currency={t.currencyCode}
                      flow={t.type === 'income' ? 'in' : 'out'}
                      className="shrink-0"
                    />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <SpendingCard overview={overview} categories={categories} className="lg:col-span-3" />
      </div>
    </>
  );
}
