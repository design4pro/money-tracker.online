import type { CSSProperties, ReactNode } from 'react';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money, moneyWidthEm } from '~/components/money';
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
 * A figure of a month in the list layouts: the label on the left and the amount on the right. In and Out are quieter
 * and smaller than the net result.
 */
const MONTH_LINE =
  'text-right @max-[41.5rem]:flex @max-[41.5rem]:items-baseline @max-[41.5rem]:gap-3 @max-[41.5rem]:p-0';
const MONTH_DETAIL = `${MONTH_LINE} @max-[41.5rem]:text-caption @max-[41.5rem]:text-muted-foreground`;

/** The name of a figure, shown only in the list layouts, where the header row is hidden. */
function LineLabel({ children }: { children: string }) {
  return <span className="hidden text-muted-foreground @max-[41.5rem]:inline">{children}</span>;
}

/**
 * An amount's box: 10rem (`AMOUNT_BOX`) whatever the amount, at the end of its cell, so hiding amounts moves nothing
 * in any layout.
 */
function AmountBox({ children, className, slot }: { children: ReactNode; className?: string; slot?: string }) {
  return (
    <span data-slot={slot} className={cn('ml-auto block w-40 shrink-0 text-right', className)}>
      {children}
    </span>
  );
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
  const hidden = useAmountsHidden();
  // In's box in the two-line list: as wide as the widest In of these months would print, at most 10rem. It reads the
  // amounts, never the Hide amounts state, so hiding them keeps the box.
  const inEm = Math.max(0, ...overview.trend.map((m) => moneyWidthEm(m.income, currency)));
  const inBox = { '--in-box': `min(10rem, ${inEm.toFixed(2)}em)` } as CSSProperties;

  return (
    // The columns have fixed widths (table-fixed), so showing or hiding amounts moves nothing. Amounts, the net
    // worth included, get 11rem, room for 11 digits at the 12px floor of `fit`. The month takes the free width, or
    // 9rem once the bars show and take it instead. Each extra column shows only where the month still fits beside
    // it: the net worth from 52.5rem, the bars from 62.5rem. Below 41.5rem not even the month and three amounts
    // fit, so the table becomes a list and the column names stay for screen readers only. From 25rem each month
    // takes two lines: the month and Net, then In and Out, each amount in a box after its label (In's box as wide as
    // the widest In, at most 10rem, right after its label; Net's and Out's 10rem at the row's right edge). Below 25rem
    // two boxes no longer fit side by side, so each month takes four lines: the month, then In, Out and Net, one
    // amount a line. The table stops at 72rem, so on a wide screen the bars (at most about 19rem) stay next to their
    // figures.
    <Table
      aria-label="Income and expenses by month"
      className="table-fixed max-w-6xl @max-[41.5rem]:block"
      style={inBox}
    >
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
            className="@max-[41.5rem]:grid @max-[41.5rem]:gap-y-0.5 @max-[41.5rem]:py-2 @max-[25rem]:grid-cols-[minmax(0,1fr)] @min-[25rem]:@max-[41.5rem]:grid-cols-[minmax(0,1fr)_auto] @min-[25rem]:@max-[41.5rem]:gap-x-4"
          >
            <TableHead
              scope="row"
              className="@max-[41.5rem]:col-start-1 @max-[41.5rem]:row-start-1 @max-[41.5rem]:h-auto @max-[41.5rem]:p-0"
            >
              {monthLabel(m.month)}
            </TableHead>
            <TableCell
              className={`${MONTH_DETAIL} @max-[41.5rem]:col-start-1 @max-[41.5rem]:row-start-2 @min-[25rem]:@max-[41.5rem]:gap-2`}
            >
              <LineLabel>In</LineLabel>
              {/*
                In the two-line list, In's box follows its label, so its amount never reads as Out's, whose label comes
                next on the line. The box is as wide as the widest In of the months and its amount sits at its right
                edge, so the In amounts of every month end in one column. While hidden, "••••" sits at its left edge,
                right after "In", so its place gives no hint of the amount's length (`data-slot="in-box"` tells the Hide amounts
                spec that this amount keeps its box's left edge, not its own).
              */}
              <AmountBox
                slot="in-box"
                className={cn(
                  '@min-[25rem]:@max-[41.5rem]:ml-0 @min-[25rem]:@max-[41.5rem]:w-(--in-box)',
                  hidden ? '@min-[25rem]:@max-[41.5rem]:text-left' : '@min-[25rem]:@max-[41.5rem]:text-right',
                )}
              >
                <Money amount={m.income} currency={currency} fit={AMOUNT_BOX} />
              </AmountBox>
            </TableCell>
            <TableCell
              className={`${MONTH_DETAIL} @max-[25rem]:col-start-1 @max-[25rem]:row-start-3 @min-[25rem]:@max-[41.5rem]:col-start-2 @min-[25rem]:@max-[41.5rem]:row-start-2 @min-[25rem]:@max-[41.5rem]:gap-2`}
            >
              <LineLabel>Out</LineLabel>
              <AmountBox>
                <Money amount={m.expense} currency={currency} fit={AMOUNT_BOX} />
              </AmountBox>
            </TableCell>
            <TableCell
              className={`${MONTH_LINE} @max-[25rem]:col-start-1 @max-[25rem]:row-start-4 @min-[25rem]:@max-[41.5rem]:col-start-2 @min-[25rem]:@max-[41.5rem]:row-start-1 @min-[25rem]:@max-[41.5rem]:gap-2`}
            >
              <LineLabel>Net</LineLabel>
              <AmountBox>
                <Money amount={m.net} currency={currency} change fit={AMOUNT_BOX} />
              </AmountBox>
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
