import { useState } from 'react';
import { CartesianGrid, Line, LineChart, XAxis } from 'recharts';
import { LineLabel } from '~/components/cash-flow-table';
import { ChangeBadge } from '~/components/dashboard/net-worth-widget';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
} from '~/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { formatDate } from '~/lib/format';
import { formatRange, labelPeriods } from '~/lib/report-range';

import type { NetWorthHistoryDto, NetWorthPointDto } from '@mt/shared';

const CONFIG = {
  netWorth: { label: 'Net worth', color: 'var(--chart-1)' },
  assets: { label: 'Assets', color: 'var(--color-chart-income)' },
  liabilities: { label: 'Liabilities', color: 'var(--color-chart-expense)' },
} satisfies ChartConfig;

/** The figures of a point, in the order of the table's columns and the chart's lines. */
const SERIES = ['netWorth', 'assets', 'liabilities'] as const;
type Series = (typeof SERIES)[number];
/** The series the reader can switch off; net worth is always drawn. */
const OPTIONAL_SERIES = ['assets', 'liabilities'] as const;
/** Each line has its own dash pattern, so the series differ by more than colour. */
const DASHES: Record<Series, string | undefined> = { netWorth: undefined, assets: '6 4', liabilities: '2 3' };

/**
 * Below 41.5rem the date and three amount columns do not fit, so each point becomes four lines: its date, then each
 * figure with its name, and the header row stays for screen readers only.
 */
const FIGURE_LINE =
  'text-right @max-[41.5rem]:flex @max-[41.5rem]:items-baseline @max-[41.5rem]:justify-between @max-[41.5rem]:gap-3 @max-[41.5rem]:p-0';

/**
 * Net worth over a report range: how much it changed, a line chart with assets and liabilities beside net worth, then
 * the same points as a table.
 */
export function NetWorthHistoryCard({ history }: { history: NetWorthHistoryDto }) {
  const { granularity, points, change, changePercent } = history;
  const currency = history.currencyCode ?? '';
  const [optional, setOptional] = useState<string[]>([...OPTIONAL_SERIES]);
  const shown = SERIES.filter((key) => key === 'netWorth' || optional.includes(key));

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
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
              <ToggleGroup
                type="multiple"
                variant="outline"
                size="sm"
                aria-label="Also show on the chart"
                value={optional}
                onValueChange={setOptional}
              >
                {OPTIONAL_SERIES.map((key) => (
                  <ToggleGroupItem key={key} value={key} className="gap-1.5">
                    <LineSample series={key} />
                    {CONFIG[key].label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <NetWorthLineChart history={history} currency={currency} shown={shown} />
            </div>
            {/* Fixed widths, so showing or hiding amounts moves nothing. Newest first, like the cash flow table. */}
            <Table aria-label={`Net worth by ${granularity}`} className="table-fixed max-w-4xl @max-[41.5rem]:block">
              <TableHeader className="@max-[41.5rem]:sr-only">
                <TableRow>
                  <TableHead scope="col">Date</TableHead>
                  {SERIES.map((key) => (
                    <TableHead key={key} scope="col" className={`${AMOUNT_COLUMN} text-right`}>
                      {CONFIG[key].label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody className="@max-[41.5rem]:block">
                {[...points].reverse().map((point) => (
                  <TableRow
                    key={point.date}
                    className="@max-[41.5rem]:grid @max-[41.5rem]:grid-cols-[minmax(0,1fr)] @max-[41.5rem]:gap-y-0.5 @max-[41.5rem]:px-3 @max-[41.5rem]:py-2"
                  >
                    <TableHead scope="row" className="whitespace-normal @max-[41.5rem]:h-auto @max-[41.5rem]:p-0">
                      {formatDate(point.date)}
                    </TableHead>
                    {SERIES.map((key) => (
                      <TableCell key={key} className={FIGURE_LINE}>
                        <LineLabel>{CONFIG[key].label}</LineLabel>
                        {/* The amount's box keeps its width, so hiding amounts moves nothing in either layout. */}
                        <span className="ml-auto block w-40 shrink-0 text-right">
                          <Money amount={point[key]} currency={currency} fit={AMOUNT_BOX} />
                        </span>
                      </TableCell>
                    ))}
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

/** A short stroke in a series' colour and dash pattern: its key on the switches and in the chart's legend. */
function LineSample({ series }: { series: Series }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0">
      <line
        x1="0"
        y1="8"
        x2="16"
        y2="8"
        stroke={CONFIG[series].color}
        strokeWidth="2"
        strokeDasharray={DASHES[series]}
      />
    </svg>
  );
}

/**
 * Net worth as a solid line in the first chart colour (a level, neither gain nor loss), assets dashed in the income
 * colour and liabilities dotted in the expense colour. There is no Y axis; the table beside the chart lists every point.
 * Plot values are numbers for geometry only; the tooltip prints the decimal strings through `Money`, so Hide amounts
 * masks them. One point has no line to draw, so it shows as a dot. The chart takes no keyboard focus (no accessibility
 * layer).
 */
function NetWorthLineChart({
  history,
  currency,
  shown,
}: {
  history: NetWorthHistoryDto;
  currency: string;
  shown: Series[];
}) {
  const data = labelPeriods({ ...history, periods: history.points }).map((point) => ({
    ...point,
    // Numbers only to place the points; the figures shown come from the point's decimal strings.
    plot: {
      netWorth: Number(point.netWorth),
      assets: Number(point.assets),
      liabilities: Number(point.liabilities),
    },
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
              formatter={(_value, name, item) => (
                <span className="flex w-full justify-between gap-4">
                  <span>{CONFIG[name as Series].label}</span>
                  <Money amount={(item.payload as NetWorthPointDto)[name as Series]} currency={currency} />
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
        <ChartLegend
          content={() => (
            <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-3">
              {shown.map((key) => (
                <li key={key} className="flex items-center gap-1.5">
                  <LineSample series={key} />
                  {CONFIG[key].label}
                </li>
              ))}
            </ul>
          )}
        />
        {shown.map((key) => (
          <Line
            key={key}
            name={key}
            dataKey={`plot.${key}`}
            type="linear"
            stroke={`var(--color-${key})`}
            strokeWidth={2}
            strokeDasharray={DASHES[key]}
            dot={data.length === 1}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}
