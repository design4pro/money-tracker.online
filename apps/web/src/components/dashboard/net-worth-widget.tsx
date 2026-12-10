import Big from 'big.js';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Badge } from '~/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { percentChange } from '~/lib/dashboard-figures';
import { formatChangePercent } from '~/lib/format';
import { monthLabel } from '~/lib/months';
import { cn } from '~/lib/utils';

import type { OverviewDto } from '@mt/shared';

/** How many month ends the table lists. */
const MONTH_ENDS = 6;

/** Classes of the table's list layout, below a 21rem table: two lines per month, the amount on the second. */
const LIST = '@max-[21rem]:p-0';

/**
 * A change in percent as a badge: green and ↗ for a rise, red and ↘ for a fall, plain for none. With `tone="cost"`
 * (spending) the colours swap, since a rise is bad: red and ↗, green and ↘. `'new'` is a plain "New", for a figure
 * that had nothing to compare with. The sign is in the text, so the colour and the arrow only repeat it. A percent is
 * not an amount, so it stays while amounts are hidden.
 */
export function ChangeBadge({
  percent,
  tone = 'gain',
  format = formatChangePercent,
  className,
}: {
  percent: number | 'new';
  tone?: 'gain' | 'cost';
  /** How the change reads, when it is not in percent (percentage points). */
  format?: (change: number) => string;
  className?: string;
}) {
  if (percent === 'new') {
    return (
      <Badge variant="outline" className={cn('tabular-nums', className)}>
        New
      </Badge>
    );
  }
  const good = tone === 'gain' ? percent > 0 : percent < 0;
  const variant = percent === 0 ? 'outline' : good ? 'success' : 'danger';
  return (
    <Badge variant={variant} className={cn('tabular-nums', className)}>
      {percent > 0 && <ArrowUpRight aria-hidden="true" />}
      {percent < 0 && <ArrowDownRight aria-hidden="true" />}
      {format(percent)}
    </Badge>
  );
}

/**
 * Net worth: today's figure, how much it changed in the chosen month (from the end of the month before to the end of
 * this one) and the last six month ends as a table. The headline and the table stack, and sit side by side once the
 * panel is 42rem wide, as it is where the widget spans two columns.
 */
export function NetWorthWidget({ overview }: { overview: OverviewDto }) {
  const currency = overview.currencyCode ?? '';
  const index = overview.netWorthTrend.findIndex((m) => m.month === overview.month);
  const end = overview.netWorthTrend[index]?.netWorth;
  const before = index > 0 ? overview.netWorthTrend[index - 1]?.netWorth : undefined;
  const change = end !== undefined && before !== undefined ? new Big(end).minus(before).toString() : null;
  const percent = end !== undefined && before !== undefined ? percentChange(end, before) : null;
  const monthEnds = overview.netWorthTrend.slice(-MONTH_ENDS).reverse();

  return (
    <WidgetCard id="net-worth" title="Net worth" action={<WidgetLink to="/accounts" label="Open accounts" />}>
      <div className="@container">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @2xl:grid-cols-2 @2xl:items-start @2xl:gap-x-10">
          <div className="grid content-start gap-4">
            {/*
              Each figure sits on a line of a fixed height and in a box as wide as its line, so its size and place
              never depend on the amount: a long amount shrinks by its length (never below 14px), and "••••" takes its
              place without moving anything.
            */}
            <div>
              <p className="text-sm text-muted-foreground">Today</p>
              <p className="@container text-3xl leading-9 font-semibold">
                <Money amount={overview.netWorth} currency={currency} fit="100cqi" fitMin="14px" />
              </p>
            </div>
            {change !== null && (
              <div role="group" aria-labelledby="net-worth-change">
                {/*
                  The badge follows the caption, whose width never depends on an amount, so it sits by the figure at
                  every width and hiding amounts moves nothing. A badge too wide for the rest of the line wraps under
                  the caption.
                */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p id="net-worth-change" className="text-sm text-muted-foreground">
                    Change in {monthLabel(overview.month)}
                  </p>
                  {percent !== null && <ChangeBadge percent={percent} />}
                </div>
                {/* The figure's box is as wide as its line, so a long change shrinks by its length (never below 12px). */}
                <p className="@container text-lg leading-7 font-medium">
                  <Money amount={change} currency={currency} change fit="100cqi" />
                </p>
              </div>
            )}
          </div>
          {/*
            Fixed widths (table-fixed), so hiding amounts moves nothing. Below a 21rem table (a phone) the amount's
            column would leave the month too little room, so each month takes two lines, as on Expenses structure: the
            month, then its amount in a box as wide as the row. A month name never wraps.
          */}
          <div className="@container min-w-0">
            <Table aria-label="Net worth at month end" className="table-fixed @max-[21rem]:block">
              <TableHeader className="@max-[21rem]:sr-only">
                <TableRow>
                  <TableHead scope="col">Month</TableHead>
                  <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                    Net worth
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="@max-[21rem]:block">
                {monthEnds.map((m) => (
                  <TableRow
                    key={m.month}
                    className="@max-[21rem]:grid @max-[21rem]:grid-cols-[minmax(0,1fr)] @max-[21rem]:gap-y-0.5 @max-[21rem]:px-2 @max-[21rem]:py-2"
                  >
                    <TableHead scope="row" className={`${LIST} @max-[21rem]:h-auto`}>
                      {monthLabel(m.month)}
                    </TableHead>
                    <TableCell className={`text-right ${LIST}`}>
                      <Money amount={m.netWorth} currency={currency} fit={AMOUNT_BOX} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </WidgetCard>
  );
}
