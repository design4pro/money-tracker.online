import { CartesianGrid, Line, LineChart, XAxis } from 'recharts';
import { ChangeBadge } from '~/components/dashboard/net-worth-widget';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from '~/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { formatDate } from '~/lib/format';
import { formatRange, labelPeriods } from '~/lib/report-range';

import type { NetWorthHistoryDto, NetWorthPointDto } from '@mt/shared';

const CONFIG = { netWorth: { label: 'Net worth', color: 'var(--chart-1)' } } satisfies ChartConfig;

/** Net worth over a report range: how much it changed, a line chart, then the same points as a table. */
export function NetWorthHistoryCard({ history }: { history: NetWorthHistoryDto }) {
  const { granularity, points, change, changePercent } = history;
  const currency = history.currencyCode ?? '';

  return (
    <Card variant="layer" aria-labelledby="net-worth-title" className="min-w-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="net-worth-title" className="text-lg">
          Net worth
        </CardTitle>
        {points.length > 0 && <CardDescription>{formatRange(history)}</CardDescription>}
      </CardHeader>
      <CardContent className="@container grid grid-cols-[minmax(0,1fr)] gap-6">
        {points.length === 0 ? (
          <p className="text-muted-foreground">
            No net worth to show: this range starts after today. Pick an earlier range.
          </p>
        ) : (
          <>
            <div role="group" aria-label="Change over the range" className="grid gap-1">
              <span className="text-sm text-muted-foreground">Change over the range</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-2xl font-semibold">
                  <Money amount={change} currency={currency} change />
                </span>
                {changePercent === null ? (
                  <span className="text-sm text-muted-foreground">no previous data</span>
                ) : (
                  <ChangeBadge percent={changePercent} />
                )}
              </span>
            </div>
            <NetWorthLineChart history={history} currency={currency} />
            {/* Fixed widths, so showing or hiding amounts moves nothing. Newest first, like the cash flow table. */}
            <Table aria-label={`Net worth by ${granularity}`} className="table-fixed max-w-xl">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Date</TableHead>
                  <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                    Net worth
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...points].reverse().map((point) => (
                  <TableRow key={point.date}>
                    <TableHead scope="row" className="whitespace-normal">
                      {formatDate(point.date)}
                    </TableHead>
                    <TableCell className="text-right">
                      <Money amount={point.netWorth} currency={currency} fit={AMOUNT_BOX} />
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

/**
 * Net worth as a line in the first chart colour: a level, neither gain nor loss. There is no Y axis; the table beside
 * the chart lists every point. Plot values are numbers for geometry only; the tooltip prints the decimal strings
 * through `Money`, so Hide amounts masks them. One point has no line to draw, so it shows as a dot. The chart takes no
 * keyboard focus (no accessibility layer).
 */
function NetWorthLineChart({ history, currency }: { history: NetWorthHistoryDto; currency: string }) {
  const data = labelPeriods({ ...history, periods: history.points }).map((point) => ({
    ...point,
    // A number only to place the point; the figure shown comes from `netWorth`, the decimal string.
    value: Number(point.netWorth),
  }));
  return (
    <ChartContainer
      config={CONFIG}
      className="h-48 w-full md:h-72"
      role="img"
      aria-label={`Net worth by ${history.granularity} chart`}
    >
      <LineChart data={data} accessibilityLayer={false} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="axisLabel" tickLine={false} axisLine={false} interval="equidistantPreserveStart" />
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(_value, _name, item) => (
                <span className="flex w-full justify-between gap-4">
                  <span>{CONFIG.netWorth.label}</span>
                  <Money amount={(item.payload as NetWorthPointDto).netWorth} currency={currency} />
                </span>
              )}
              labelFormatter={(_label, items) => {
                const point = items[0]?.payload as NetWorthPointDto | undefined;
                return point ? formatDate(point.date) : null;
              }}
              hideIndicator
            />
          }
        />
        <Line
          dataKey="value"
          type="linear"
          stroke="var(--color-netWorth)"
          strokeWidth={2}
          dot={data.length === 1}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}
