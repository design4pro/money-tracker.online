import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { DISPLAY_LOCALE } from '~/lib/format';
import { monthLabel } from '~/lib/months';
import { barPercent, largest } from '~/lib/shares';
import { cn } from '~/lib/utils';

import type { OverviewDto } from '@mt/shared';

/**
 * A bar whose meaning is always written next to it; the bar itself is decoration for sighted users. The track is
 * `fill`, which shows on both zebra rows in both modes.
 */
export function Bar({ percent, color = 'bg-primary' }: { percent: number; color?: string }) {
  return (
    <span aria-hidden="true" className="my-1 block h-2 w-full rounded bg-fill">
      <span className={`block h-2 rounded ${color}`} style={{ width: `${percent}%` }} />
    </span>
  );
}

const monthShort = new Intl.DateTimeFormat(DISPLAY_LOCALE, { month: 'short', timeZone: 'UTC' });

/** The overview's months for `TrendChart`, each with its short name ("Mar") as the axis label. */
export function chartMonths(trend: OverviewDto['trend']) {
  return trend.map((m) => ({ ...m, label: monthShort.format(new Date(`${m.month}-01T00:00:00Z`)) }));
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

/**
 * Income, expenses and net of the overview's months, newest first: the text beside the income and expenses chart.
 * It sits in a `@container`, whose width picks the layout.
 *
 * `worthAndBars` adds the net worth at each month's end and a pair of bars per month, where the card is wide enough
 * for them.
 */
export function CashFlowTable({
  overview,
  currency,
  worthAndBars,
}: {
  overview: OverviewDto;
  currency: string;
  worthAndBars: boolean;
}) {
  const trendMax = largest(overview.trend.flatMap((m) => [m.income, m.expense]));
  const worthOf = new Map(overview.netWorthTrend.map((m) => [m.month, m.netWorth]));

  return (
    // The columns have fixed widths (table-fixed), so showing or hiding amounts moves nothing. Amounts, the net
    // worth included, get 11rem, room for 11 digits at the 12px floor of `fit`. The month takes the free width, or
    // 9rem once the bars show and take it instead. Each extra column shows only where the month still fits beside
    // it: the net worth from 52.5rem, the bars from 62.5rem. Below 41.5rem not even the month and three amounts
    // fit, so each month becomes four lines: the month, then In, Out and Net, each with its label on the left and
    // its amount on the right; the column names then stay for screen readers only. The table stops at 72rem, so on
    // a wide screen the bars (at most about 19rem) stay next to their figures.
    <Table aria-label="Income and expenses by month" className="table-fixed max-w-6xl @max-[41.5rem]:block">
      <TableHeader className="@max-[41.5rem]:sr-only">
        <TableRow>
          <TableHead scope="col" className={cn(worthAndBars && 'w-36 @max-[62.5rem]:w-auto')}>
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
          {worthAndBars && (
            <>
              <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right @max-[52.5rem]:hidden`}>
                Net worth at month end
              </TableHead>
              <TableHead scope="col" className="@max-[62.5rem]:hidden">
                Income and expenses
              </TableHead>
            </>
          )}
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
            {worthAndBars && (
              <>
                <TableCell className="text-right @max-[52.5rem]:hidden">
                  <Money amount={worthOf.get(m.month) ?? '0'} currency={currency} fit={AMOUNT_BOX} />
                </TableCell>
                <TableCell className="@max-[62.5rem]:hidden">
                  <Bar percent={barPercent(m.income, trendMax)} color="bg-chart-income" />
                  <Bar percent={barPercent(m.expense, trendMax)} color="bg-chart-expense" />
                </TableCell>
              </>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
