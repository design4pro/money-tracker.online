import { SpendingStructure, TrendChart } from '~/components/charts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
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

/**
 * A figure of a month in the list layout: its own line, the label on the left and the amount on the right. In and Out
 * are quieter and smaller than the net result.
 */
const MONTH_LINE =
  'text-right @max-[41.5rem]:flex @max-[41.5rem]:justify-between @max-[41.5rem]:gap-3 @max-[41.5rem]:p-0';
const MONTH_DETAIL = `${MONTH_LINE} @max-[41.5rem]:text-caption @max-[41.5rem]:text-muted-foreground`;

/** The name of a figure, shown only in the list layout, where the header row is hidden. */
function LineLabel({ children }: { children: string }) {
  return <span className="hidden text-muted-foreground @max-[41.5rem]:inline">{children}</span>;
}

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
        {/*
          The columns have fixed widths (table-fixed), so showing or hiding amounts moves nothing. Amounts, the net
          worth included, get 11rem, room for 11 digits at the 12px floor of `fit`. The month takes the free width, or
          9rem once the bars show and take it instead. Each extra column shows only where the month still fits beside
          it: the net worth from 52.5rem, the bars from 62.5rem. Below 41.5rem not even the month and three amounts
          fit, so each month becomes four lines: the month, then In, Out and Net, each with its label on the left and
          its amount on the right; the column names then stay for screen readers only. The table stops at 72rem, so on
          a wide screen the bars (at most about 19rem) stay next to their figures.
        */}
        <Table aria-label="Income and expenses by month" className="table-fixed max-w-6xl @max-[41.5rem]:block">
          <TableHeader className="@max-[41.5rem]:sr-only">
            <TableRow>
              <TableHead scope="col" className="w-36 @max-[62.5rem]:w-auto">
                Month
              </TableHead>
              <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                Income
              </TableHead>
              <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                Expenses
              </TableHead>
              <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                Net
              </TableHead>
              <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right @max-[52.5rem]:hidden`}>
                Net worth at month end
              </TableHead>
              <TableHead scope="col" className="@max-[62.5rem]:hidden">
                Income and expenses
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="@max-[41.5rem]:block">
            {[...overview.trend].reverse().map((m) => (
              <TableRow
                key={m.month}
                className="@max-[41.5rem]:grid @max-[41.5rem]:grid-cols-[minmax(0,1fr)] @max-[41.5rem]:gap-y-0.5 @max-[41.5rem]:py-2"
              >
                <TableHead scope="row" className="@max-[41.5rem]:row-start-1 @max-[41.5rem]:h-auto @max-[41.5rem]:p-0">
                  {monthLabel(m.month)}
                </TableHead>
                <TableCell className={`${MONTH_DETAIL} @max-[41.5rem]:row-start-2`}>
                  <LineLabel>In</LineLabel>
                  <Money amount={m.income} currency={currency} fit={AMOUNT_BOX} />
                </TableCell>
                <TableCell className={`${MONTH_DETAIL} @max-[41.5rem]:row-start-3`}>
                  <LineLabel>Out</LineLabel>
                  <Money amount={m.expense} currency={currency} fit={AMOUNT_BOX} />
                </TableCell>
                <TableCell className={`${MONTH_LINE} @max-[41.5rem]:row-start-4`}>
                  <LineLabel>Net</LineLabel>
                  <Money amount={m.net} currency={currency} change fit={AMOUNT_BOX} />
                </TableCell>
                <TableCell className="text-right @max-[52.5rem]:hidden">
                  <Money amount={worthOf.get(m.month) ?? '0'} currency={currency} fit={AMOUNT_BOX} />
                </TableCell>
                <TableCell className="@max-[62.5rem]:hidden">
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
      {/*
        Columns by the content's width, not the window's: four only where each card is at least 15rem wide, two where
        each is at least 11rem.
      */}
      <div className="mb-8 @container">
        <section
          aria-label="Summary"
          className="grid grid-cols-1 gap-4 @min-[23rem]:grid-cols-2 @min-[63rem]:grid-cols-4"
        >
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
              {/*
                The figure scales with the card. A long amount shrinks further, by its length, to fit the card's width
                less its 2rem of padding, but never below 14px. From a 15rem card 12 digits fit on one line at 14px. A
                narrower card always keeps room for two lines, amounts shown or hidden, and a long amount breaks after
                its currency code. The line keeps the height of the usual size, so hiding amounts moves nothing.
              */}
              <CardContent className="text-[clamp(1.125rem,8cqi,1.75rem)] leading-tight font-semibold @max-[15rem]:min-h-[calc(2lh+2rem)]">
                <Money
                  amount={amount}
                  currency={currency}
                  change={change}
                  fit="calc(100cqi - 2rem)"
                  fitMin="14px"
                  wrap
                />
              </CardContent>
            </Card>
          ))}
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <CashFlowCard overview={overview} title={`Last ${overview.trend.length} months`} className="lg:col-span-2" />

        {/* As tall as its rows: beside the taller cash flow card it does not stretch into an empty panel. */}
        <Card variant="layer" aria-labelledby="recent" className="min-w-0 self-start">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} id="recent" className="text-lg">
              Recent transactions
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">No transactions yet.</p>
            ) : (
              // The amount has a 7.5rem column, so hiding amounts leaves the text beside it as wide as it was. Each
              // item has two lines (the text and its date); a long amount may take both. Both columns stretch to the
              // item's height, so the amount's box is as tall whether it shows, wraps or is hidden.
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm">
                {recent.map((t) => (
                  <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
                    <span className="min-w-0">
                      <span className="block truncate">{t.note ?? name(t.categoryId)}</span>
                      <time dateTime={t.time} className="text-caption text-muted-foreground">
                        {formatDate(t.time)}
                      </time>
                    </span>
                    <span className="text-right">
                      <Money
                        amount={t.amount}
                        currency={t.currencyCode}
                        flow={t.type === 'income' ? 'in' : 'out'}
                        fit="7.5rem"
                        wrap
                      />
                    </span>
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
