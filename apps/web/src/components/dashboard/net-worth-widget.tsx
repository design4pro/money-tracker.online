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

/**
 * A change in percent as a badge: green and ↗ for a rise, red and ↘ for a fall, plain for none. The sign is in the
 * text, so the colour and the arrow only repeat it. A percent is not an amount, so it stays while amounts are hidden.
 */
export function ChangeBadge({ percent, className }: { percent: number; className?: string }) {
  const variant = percent > 0 ? 'success' : percent < 0 ? 'danger' : 'outline';
  return (
    <Badge variant={variant} className={cn('tabular-nums', className)}>
      {percent > 0 && <ArrowUpRight aria-hidden="true" />}
      {percent < 0 && <ArrowDownRight aria-hidden="true" />}
      {formatChangePercent(percent)}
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
                <p id="net-worth-change" className="text-sm text-muted-foreground">
                  Change in {monthLabel(overview.month)}
                </p>
                {/*
                  The change keeps at least 11rem, room for 12 digits with sign and code at 12px; a badge too wide to
                  sit beside that wraps to the line below, at the right. The wrap depends on the badge only.
                */}
                <p className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-lg leading-7 font-medium">
                  <span className="@container min-w-0 flex-[1_1_11rem]">
                    <Money amount={change} currency={currency} change fit="100cqi" />
                  </span>
                  {percent !== null && <ChangeBadge percent={percent} className="ml-auto" />}
                </p>
              </div>
            )}
          </div>
          {/* Fixed widths (table-fixed), so hiding amounts moves nothing; a long month name wraps instead. */}
          <Table aria-label="Net worth at month end" className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Month</TableHead>
                <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                  Net worth
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {monthEnds.map((m) => (
                <TableRow key={m.month}>
                  <TableHead scope="row" className="whitespace-normal">
                    {monthLabel(m.month)}
                  </TableHead>
                  <TableCell className="text-right">
                    <Money amount={m.netWorth} currency={currency} fit={AMOUNT_BOX} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </WidgetCard>
  );
}
