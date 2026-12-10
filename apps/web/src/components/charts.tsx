import Big from 'big.js';
import type { ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  XAxis,
  YAxis,
} from 'recharts';
import { Money } from '~/components/money';
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
} from '~/components/ui/chart';
import { formatDate, formatDayMonth, formatPercent } from '~/lib/format';
import { monthLabel } from '~/lib/months';
import { MAX_SLICES, type Slice } from '~/lib/shares';
import { cn } from '~/lib/utils';

/** Categorical chart palette (DESIGN.md, Chart); series 7 and later are grouped into the neutral "other". */
const SERIES_VAR = (series: number | null) =>
  series === null ? 'var(--color-chart-other)' : `var(--chart-${series + 1})`;

/** A share that rounds to zero but is not zero reads "<0.1%", so a real expense never looks like nothing. */
export const shareText = (slice: Slice<never>) =>
  slice.percent === 0 && new Big(slice.amount).gt(0) ? `<${formatPercent(0.1)}` : formatPercent(slice.percent);

/** One shape per series plus the last for "other", so neighbouring swatches differ in shape as well as colour. */
const SWATCH_SHAPES = [
  'rounded-full',
  'rounded-sm',
  'rounded-none',
  'rounded-full',
  'rounded-sm',
  'rounded-none',
  'rounded-full',
];

/** The swatch of a spending slice: its chart colour and its shape. Decoration; the slice's name is written next to it. */
export function ChartSwatch({ series }: { series: number | null }) {
  return (
    <span
      aria-hidden="true"
      className={`size-3 ${SWATCH_SHAPES[series ?? MAX_SLICES]}`}
      style={{ background: SERIES_VAR(series) }}
    />
  );
}

/**
 * The spending ring, a Recharts pie. It takes no keyboard focus (no accessibility layer, no tab stop on the pie): a
 * legend or a table beside it carries the same figures. `children` sit over the ring's centre, in an HTML layer that
 * ignores the pointer, so text there goes through `Money` like any other amount. Screen readers skip that layer: what
 * it shows must also be written outside the ring.
 */
export function SpendingRing({
  slices,
  className,
  children,
}: {
  slices: Slice<never>[];
  /** The ring's size; 10rem unless the page sets it. */
  className?: string;
  children?: ReactNode;
}) {
  const config: ChartConfig = Object.fromEntries(
    slices.map((slice) => [slice.key, { label: slice.label, color: SERIES_VAR(slice.series) }]),
  );
  const ring = (
    <ChartContainer
      config={config}
      className={cn('aspect-square size-40 shrink-0', children ? 'size-full' : className)}
      role="img"
      aria-label="Spending structure chart"
    >
      {/* With text in its centre the ring has no margin, so its radii are shares of the box's half (96px for 12rem). */}
      <PieChart accessibilityLayer={false} {...(children ? { margin: { top: 0, right: 0, bottom: 0, left: 0 } } : {})}>
        <Pie
          rootTabIndex={-1}
          // oxlint-disable-next-line mt/money-no-float -- sizes the pie slice; the labels read the decimal string in `amount`
          data={slices.map((slice) => ({ ...slice, value: Number(slice.amount) }))}
          dataKey="value"
          nameKey="key"
          // With text in its centre the ring fills its box (96% of the half, 2 × 92px for a 192px box) and its hole is
          // 74% of the half (142px across), so "Total" and the centre's 7rem by 2.5rem amount box under it clear the
          // ring by at least 8px. Without, Recharts' 5px margin and 80% and 60% of what is left.
          innerRadius={children ? '74%' : '60%'}
          outerRadius={children ? '96%' : '80%'}
          stroke="var(--card)"
          strokeWidth={2}
          isAnimationActive={false}
        >
          {slices.map((slice) => (
            <Cell key={slice.key} fill={SERIES_VAR(slice.series)} />
          ))}
        </Pie>
      </PieChart>
    </ChartContainer>
  );
  if (!children) return ring;
  return (
    <div className={cn('relative aspect-square size-40 shrink-0', className)}>
      {ring}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The FIRE progress ring, a Recharts radial bar from 0 to 100 on the `fill` track, in the brand colour like the Goals
 * bar: the percentage is printed in its centre, so the colour carries nothing alone (DESIGN.md, Chart Text Rule). A
 * progress past 100 fills the ring. While `hidden` the ring is an empty track. It takes no keyboard focus. `children`
 * sit over the centre in an HTML layer that ignores the pointer and that screen readers skip: the ring's `label`
 * carries the same figure.
 */
export function FireRing({
  pct,
  hidden,
  label,
  className,
  children,
}: {
  /** The progress in percent, 0 or more. */
  pct: number;
  hidden: boolean;
  /** What the ring's image says, such as "FIRE progress: 12.3% of the FIRE number". */
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  const config = { progress: { label: 'FIRE progress', color: 'var(--primary)' } } satisfies ChartConfig;
  const value = hidden ? 0 : Math.min(Math.max(pct, 0), 100);
  return (
    <div className={cn('relative aspect-square size-40 shrink-0', className)}>
      <ChartContainer config={config} className="size-full" role="img" aria-label={label}>
        <RadialBarChart
          data={[{ name: 'progress', value }]}
          accessibilityLayer={false}
          startAngle={90}
          endAngle={-270}
          innerRadius="74%"
          outerRadius="96%"
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        >
          <PolarAngleAxis type="number" domain={[0, 100]} tick={false} axisLine={false} />
          <RadialBar
            dataKey="value"
            fill="var(--primary)"
            background={{ fill: 'var(--color-fill)' }}
            cornerRadius={value > 0 && value < 100 ? 8 : 0}
            isAnimationActive={false}
          />
        </RadialBarChart>
      </ChartContainer>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Spending structure. The ring is a Recharts pie; the legend beside it names every slice with its percent and
 * amount, so no information rests on colour. Each swatch also differs in shape. The ring takes no keyboard focus
 * (no accessibility layer, no tab stop on the pie): the legend carries the same figures.
 */
export function SpendingStructure({ slices, currency }: { slices: Slice<never>[]; currency: string }) {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <SpendingRing slices={slices} />
      {/*
        A row's shape follows the legend's width, never the amounts. Below 21rem: the swatch, the name and the
        percentage on the first line, the amount under the name. From 21rem: one line, the amount last in a 10rem box.
        Either way the amount's box is as wide whether amounts show or are hidden, so "••••" moves no percentage, and
        an 11-digit amount fits at 12px or more.
      */}
      <ul
        className="@container/legend grid max-w-md min-w-0 flex-1 basis-60 grid-cols-[minmax(0,1fr)] gap-1.5 text-sm"
        aria-label="Spending structure"
      >
        {slices.map((slice) => (
          <li
            key={slice.key}
            className="grid grid-cols-[0.75rem_minmax(0,1fr)_auto] items-center gap-x-2 @min-[21rem]/legend:grid-cols-[0.75rem_minmax(0,1fr)_auto_10rem]"
          >
            <ChartSwatch series={slice.series} />
            {/*
              One line with "…" from 768px, where a pointer can show the full name in the title tooltip. Below that
              (touch, no tooltip) the name gets two lines, so long names stay readable.
            */}
            <span
              className="min-w-0 truncate max-md:line-clamp-2 max-md:whitespace-normal max-md:wrap-break-word"
              title={slice.label}
            >
              {slice.label}
            </span>
            <span className="text-right tabular-nums text-muted-foreground">{shareText(slice)}</span>
            <span className="@container col-span-2 col-start-2 min-w-0 @min-[21rem]/legend:col-span-1 @min-[21rem]/legend:col-start-4 @min-[21rem]/legend:text-right">
              <Money amount={slice.amount} currency={currency} fit="100cqi" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const TREND_CONFIG = {
  income: { label: 'Income', color: 'var(--color-chart-income)' },
  expense: { label: 'Expenses (hatched)', color: 'var(--color-chart-expense)' },
} satisfies ChartConfig;

/**
 * The trend tooltip's row: the series name, then its amount from the original decimal string (the bars are drawn
 * from numbers) through `Money`, so Hide amounts masks it.
 */
export function trendTooltipFormatter(currency: string) {
  return (_value: unknown, name: unknown, item: { payload?: unknown }) => {
    const key = name === 'income' ? 'income' : 'expense';
    const text = (item.payload as { text: { income: string; expense: string } }).text;
    return (
      <span className="flex w-full justify-between gap-4">
        <span>{TREND_CONFIG[key].label}</span>
        <Money amount={text[key]} currency={currency} />
      </span>
    );
  };
}

/**
 * Income and expenses per period as paired bars; expenses are hatched, so the two series differ by pattern as well
 * as colour. Plot values are numbers for geometry only; the tooltip prints the original decimal strings.
 * The table beside the chart holds the same figures, so the chart takes no keyboard focus (no accessibility layer).
 */
export function TrendChart({
  periods,
  currency,
  label = 'Income and expenses by month chart',
  className,
}: {
  /** Oldest first; `label` names the period on the axis and in the tooltip. */
  periods: { label: string; income: string; expense: string }[];
  /** The chart's accessible name. */
  label?: string;
  currency: string;
  /** The chart's height; 12rem unless the page gives it more room. */
  className?: string;
}) {
  // oxlint-disable-next-line mt/money-no-float -- sizes the bars; the figure shown comes from `text`, the decimal string
  const data = periods.map((p) => ({ label: p.label, income: Number(p.income), expense: Number(p.expense), text: p }));
  return (
    <>
      {/* The hatch is defined outside the chart because Recharts draws only its own elements. */}
      <svg width="0" height="0" aria-hidden="true" className="absolute">
        <defs>
          <pattern id="expense-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="var(--color-chart-expense)" />
            <rect width="2" height="6" fill="var(--card)" fillOpacity="0.55" />
          </pattern>
        </defs>
      </svg>
      <ChartContainer config={TREND_CONFIG} className={cn('h-48 w-full', className)} role="img" aria-label={label}>
        <BarChart data={data} accessibilityLayer={false}>
          <CartesianGrid vertical={false} />
          {/* When labels do not all fit, every second (or third) period shows, evenly spaced from the first. */}
          <XAxis dataKey="label" tickLine={false} axisLine={false} interval="equidistantPreserveStart" />
          <ChartTooltip content={<ChartTooltipContent formatter={trendTooltipFormatter(currency)} />} />
          <ChartLegend
            content={() => (
              <ul className="flex items-center justify-center gap-4 pt-3">
                {Object.values(TREND_CONFIG).map((entry) => (
                  <li key={entry.label} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2.5 rounded-[2px]" style={{ background: entry.color }} />
                    {entry.label}
                  </li>
                ))}
              </ul>
            )}
          />
          <Bar dataKey="income" fill="var(--color-chart-income)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="expense" fill="url(#expense-hatch)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
    </>
  );
}

const SPARKLINE_CONFIG = { amount: { label: 'Spending', color: 'var(--chart-1)' } } satisfies ChartConfig;

/**
 * A category's spending over some months as a line with no axes, grid or dots, scaled from 0 to its own largest
 * month: it shows a shape, not a size, so two sparklines are not comparable by height. `points` are months, oldest
 * first, with decimal-string amounts. The figures are in a tooltip (through `Money`, so Hide amounts masks them) and
 * in a list only screen readers get, as the Recurring strip does (DESIGN.md, Chart Text Rule); the row that holds the
 * sparkline prints this month's amount and its change. The line stays drawn while amounts are hidden. No Tab stop.
 */
export function Sparkline({
  name,
  points,
  currency,
}: {
  name: string;
  points: { month: string; amount: string }[];
  currency: string;
}) {
  // oxlint-disable-next-line mt/money-no-float -- sizes the line; the figures shown come from `text`, the decimal string
  const data = points.map((point) => ({ month: point.month, value: Number(point.amount), text: point.amount }));
  return (
    <>
      <ChartContainer
        config={SPARKLINE_CONFIG}
        className="aspect-auto h-8 w-24"
        role="img"
        aria-label={`${name}, last ${points.length} months`}
      >
        <LineChart data={data} accessibilityLayer={false} margin={{ top: 3, right: 3, bottom: 3, left: 3 }}>
          {/* From 0 to this line's own largest month (at least 1, so a line of zeros lies on the baseline). */}
          <YAxis hide domain={[0, (max: number) => Math.max(max, 1)]} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(_value, _name, item) => (
                  <span className="flex w-full justify-between gap-4">
                    <span>{monthLabel((item.payload as { month: string }).month)}</span>
                    <Money amount={(item.payload as { text: string }).text} currency={currency} />
                  </span>
                )}
                hideLabel
              />
            }
          />
          <Line
            dataKey="value"
            type="linear"
            stroke="var(--color-amount)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 3 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
      <ul className="sr-only" aria-label={`${name} by month`}>
        {points.map((point) => (
          <li key={point.month}>
            {monthLabel(point.month)}: <Money amount={point.amount} currency={currency} />
          </li>
        ))}
      </ul>
    </>
  );
}

const BALANCE_CONFIG = { balance: { label: 'Balance', color: 'var(--chart-1)' } } satisfies ChartConfig;

/**
 * The balance by day as an area with a vertical gradient fill in the first chart colour: a balance is neither gain
 * nor loss, so it takes no semantic colour. There is no Y axis; the table beside the chart lists every figure the
 * line shows (a carried-over day repeats the figure above it). Plot values are numbers for geometry only; the tooltip
 * prints the original decimal strings through `Money`, so Hide amounts masks it. One day has no line to draw, so it
 * shows as a dot. The chart takes no keyboard focus (no accessibility layer).
 */
export function BalanceAreaChart({
  points,
  currency,
  className,
}: {
  points: { date: string; balance: string }[];
  currency: string;
  className?: string;
}) {
  // oxlint-disable-next-line mt/money-no-float -- sizes the area; the figure shown comes from `balance`, the decimal string
  const data = points.map((p) => ({ ...p, label: formatDayMonth(p.date), value: Number(p.balance) }));
  return (
    <ChartContainer
      config={BALANCE_CONFIG}
      className={cn('h-48 w-full', className)}
      role="img"
      aria-label="Balance by day chart"
    >
      <AreaChart data={data} accessibilityLayer={false}>
        <defs>
          <linearGradient id="balance-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.4} />
            <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} interval="equidistantPreserveStart" />
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(_value, _name, item) => (
                <span className="flex w-full justify-between gap-4">
                  <span>Balance</span>
                  <Money amount={(item.payload as { balance: string }).balance} currency={currency} />
                </span>
              )}
              labelFormatter={(_label, items) =>
                formatDate((items[0]?.payload as { date: string } | undefined)?.date ?? '')
              }
              hideIndicator
            />
          }
        />
        <Area
          dataKey="value"
          type="linear"
          stroke="var(--chart-1)"
          strokeWidth={2}
          fill="url(#balance-fill)"
          dot={data.length === 1}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
