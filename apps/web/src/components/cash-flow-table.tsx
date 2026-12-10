import type { CSSProperties, ReactNode } from 'react';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money, moneyWidthEm } from '~/components/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { DISPLAY_LOCALE } from '~/lib/format';
import { monthLabel } from '~/lib/months';
import { GRANULARITY_LABELS } from '~/lib/report-range';
import { barPercent, largest } from '~/lib/shares';
import { cn } from '~/lib/utils';

import type { OverviewDto, ReportGranularity } from '@mt/shared';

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

/** The overview's months as `CashFlowTable` rows, each with its full name ("March 2026"). */
export function monthRows(trend: OverviewDto['trend']): CashFlowRow[] {
  return trend.map((m) => ({ ...m, key: m.month, label: monthLabel(m.month) }));
}

export interface CashFlowRow {
  key: string;
  label: string;
  income: string;
  expense: string;
  net: string;
}

/**
 * A figure of a month in the list layouts: the label on the left and the amount on the right. In and Out are quieter
 * and smaller than the net result.
 */
const MONTH_LINE =
  'text-right @max-[41.5rem]:flex @max-[41.5rem]:items-baseline @max-[41.5rem]:gap-3 @max-[41.5rem]:p-0';
const MONTH_DETAIL = `${MONTH_LINE} @max-[41.5rem]:text-caption @max-[41.5rem]:text-muted-foreground`;

/** The name of a figure, shown only in the list layouts, where the header row is hidden. */
export function LineLabel({ children }: { children: string }) {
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
 * Income, expenses and net per period, newest first: the text beside the income and expenses chart. A period is a
 * month on the dashboard; on Analytics it is whatever the report is grouped by. It sits in a `@container`, whose width
 * picks the layout.
 *
 * `bars` adds a pair of bars per period, where the card is wide enough for them.
 */
export function CashFlowTable({
  rows,
  currency,
  granularity = 'month',
  bars = false,
}: {
  /** Oldest first. */
  rows: CashFlowRow[];
  currency: string;
  /** What one row covers. */
  granularity?: ReportGranularity;
  bars?: boolean;
}) {
  const period = GRANULARITY_LABELS[granularity];
  const max = largest(rows.flatMap((row) => [row.income, row.expense]));
  const hidden = useAmountsHidden();
  // In's box in the two-line list: as wide as the widest In of these periods would print, at most 10rem. It reads the
  // amounts, never the Hide amounts state, so hiding them keeps the box.
  const inEm = Math.max(0, ...rows.map((row) => moneyWidthEm(row.income, currency)));
  const inBox = { '--in-box': `min(10rem, ${inEm.toFixed(2)}em)` } as CSSProperties;

  return (
    // The columns have fixed widths (table-fixed), so showing or hiding amounts moves nothing. Amounts get 11rem,
    // room for 11 digits at the 12px floor of `fit`. The period takes the free width, or 9rem once the bars show (from
    // 62.5rem) and take it instead. Below 41.5rem not even the period and three amounts fit, so the table becomes a
    // list and the column names stay for screen readers only. From 25rem each period takes two lines: its name and
    // Net, then In and Out, each amount in a box after its label (In's box as wide as the widest In, at most 10rem,
    // right after its label; Net's and Out's 10rem at the row's right edge). Below 25rem two boxes no longer fit side
    // by side, so each period takes four lines: its name, then In, Out and Net, one amount a line. The table stops at
    // 72rem, so on a wide screen the bars (at most about 19rem) stay next to their figures.
    <Table
      aria-label={`Income and expenses by ${period.toLowerCase()}`}
      className="table-fixed max-w-6xl @max-[41.5rem]:block"
      style={inBox}
    >
      <TableHeader className="@max-[41.5rem]:sr-only">
        <TableRow>
          <TableHead scope="col" className={cn(bars && 'w-36 @max-[62.5rem]:w-auto')}>
            {period}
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
          {bars && (
            <TableHead scope="col" className="@max-[62.5rem]:hidden">
              Income and expenses
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody className="@max-[41.5rem]:block">
        {[...rows].reverse().map((row) => (
          <TableRow
            key={row.key}
            className="@max-[41.5rem]:grid @max-[41.5rem]:gap-y-0.5 @max-[41.5rem]:py-2 @max-[25rem]:grid-cols-[minmax(0,1fr)] @min-[25rem]:@max-[41.5rem]:grid-cols-[minmax(0,1fr)_auto] @min-[25rem]:@max-[41.5rem]:gap-x-4"
          >
            <TableHead
              scope="row"
              className="@max-[41.5rem]:col-start-1 @max-[41.5rem]:row-start-1 @max-[41.5rem]:h-auto @max-[41.5rem]:p-0"
            >
              {row.label}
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
                <Money amount={row.income} currency={currency} fit={AMOUNT_BOX} />
              </AmountBox>
            </TableCell>
            <TableCell
              className={`${MONTH_DETAIL} @max-[25rem]:col-start-1 @max-[25rem]:row-start-3 @min-[25rem]:@max-[41.5rem]:col-start-2 @min-[25rem]:@max-[41.5rem]:row-start-2 @min-[25rem]:@max-[41.5rem]:gap-2`}
            >
              <LineLabel>Out</LineLabel>
              <AmountBox>
                <Money amount={row.expense} currency={currency} fit={AMOUNT_BOX} />
              </AmountBox>
            </TableCell>
            <TableCell
              className={`${MONTH_LINE} @max-[25rem]:col-start-1 @max-[25rem]:row-start-4 @min-[25rem]:@max-[41.5rem]:col-start-2 @min-[25rem]:@max-[41.5rem]:row-start-1 @min-[25rem]:@max-[41.5rem]:gap-2`}
            >
              <LineLabel>Net</LineLabel>
              <AmountBox>
                <Money amount={row.net} currency={currency} change fit={AMOUNT_BOX} />
              </AmountBox>
            </TableCell>
            {bars && (
              <TableCell className="@max-[62.5rem]:hidden">
                <Bar percent={barPercent(row.income, max)} color="bg-chart-income" />
                <Bar percent={barPercent(row.expense, max)} color="bg-chart-expense" />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
