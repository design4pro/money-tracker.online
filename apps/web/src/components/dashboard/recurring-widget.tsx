import { Link } from '@tanstack/react-router';
import Big from 'big.js';
import { Bar, BarChart, Cell, ReferenceLine, XAxis } from 'recharts';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Badge } from '~/components/ui/badge';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '~/components/ui/chart';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { useLocalToday } from '~/hooks/use-local-today';
import { formatDate, formatDayMonth } from '~/lib/format';
import { occurrenceState, paymentDays, type PaymentDay, type PaymentState } from '~/lib/payment-days';
import { addDays, overdueBefore, upcomingOccurrences, type Occurrence } from '~/lib/upcoming';

import type { AccountDto, RecurringPaymentDto } from '@mt/shared';

/** How many days ahead the widget looks, today not counted: the Recurring page's 30-day choice. */
const WINDOW_DAYS = 30;
/** Rows the table lists before the rest row. */
const ROWS = 5;

const CHART_CONFIG = { out: { label: 'Going out' } } satisfies ChartConfig;

const DAY_FILL: Record<Exclude<PaymentState, null> | 'none', string> = {
  overdue: 'var(--color-chart-expense)',
  'due-soon': 'var(--color-chart-warning)',
  none: 'var(--color-chart-1)',
};

const STATE_WORDS: Record<Exclude<PaymentState, null>, string> = { overdue: 'overdue', 'due-soon': 'due soon' };

/** Below a 28rem table each payment is a list row of three lines. Literal class names, so Tailwind finds them. */
const NARROW_CELL = '@max-[28rem]:p-0';

/**
 * Recurring: what goes out in the next 30 days, as a headline, a strip of what goes out per day and a table of the
 * payments, overdue ones first. "Today" is the reader's local date once it is known, the load day (UTC) before that,
 * as on the Recurring page; "due soon" waits for the local date, so the server render and hydration agree.
 */
export function RecurringWidget({
  rules,
  accounts,
  loadedOn,
  currency,
}: {
  rules: RecurringPaymentDto[];
  accounts: AccountDto[];
  /** The UTC day the data was loaded on, `YYYY-MM-DD`. */
  loadedOn: string;
  /** The base currency, which `refAmount` is in. */
  currency: string;
}) {
  const today = useLocalToday();
  const from = today ?? loadedOn;
  const through = addDays(from, WINDOW_DAYS);
  const occurrences = upcomingOccurrences(rules, overdueBefore(today, loadedOn), through);
  const days = paymentDays(occurrences, from, through, today);

  return (
    <WidgetCard id="recurring" title="Recurring" action={<WidgetLink to="/recurring" label="Open recurring" />}>
      {rules.length === 0 ? (
        <WidgetEmpty link={{ to: '/recurring', label: 'Add one on Recurring' }}>No recurring payments yet.</WidgetEmpty>
      ) : occurrences.length === 0 ? (
        <WidgetEmpty>Nothing is due in the next {WINDOW_DAYS} days.</WidgetEmpty>
      ) : (
        <RecurringBody
          occurrences={occurrences}
          days={days}
          accounts={accounts}
          currency={currency}
          today={today}
          through={through}
        />
      )}
    </WidgetCard>
  );
}

function RecurringBody({
  occurrences,
  days,
  accounts,
  currency,
  today,
  through,
}: {
  occurrences: Occurrence[];
  days: PaymentDay[];
  accounts: AccountDto[];
  currency: string;
  today: string | null;
  through: string;
}) {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const out = days.reduce((sum, day) => sum.plus(day.out), new Big(0)).toFixed();
  const overdue = occurrences.filter((o) => o.overdue).length;
  const unconverted = occurrences.filter((o) => o.rule.refAmount === null).length;
  const shown = occurrences.slice(0, ROWS);
  const rest = occurrences.slice(ROWS);
  const restSum = (type: 'income' | 'expense') =>
    rest
      .filter((o) => o.rule.type === type && o.rule.refAmount !== null)
      .reduce((sum, o) => sum.plus(o.rule.refAmount!), new Big(0));
  const restOut = restSum('expense');
  const restIn = restSum('income');

  return (
    <div className="@container grid grid-cols-[minmax(0,1fr)] gap-4">
      <div>
        <p className="text-sm text-muted-foreground">Going out in the next {WINDOW_DAYS} days</p>
        <p className="@container text-3xl leading-9 font-semibold">
          <Money amount={out} currency={currency} flow="out" fit="100cqi" fitMin="14px" />
        </p>
        <p className="text-sm text-muted-foreground">
          {occurrences.length} {occurrences.length === 1 ? 'payment' : 'payments'}
          {overdue > 0 && ` · ${overdue} overdue`}
        </p>
      </div>
      <PaymentStrip days={days} currency={currency} />
      <Table aria-label="Recurring payments in the next 30 days" className="table-fixed @max-[28rem]:block">
        <TableHeader className="@max-[28rem]:sr-only">
          <TableRow>
            <TableHead scope="col" className="w-26">
              Date
            </TableHead>
            <TableHead scope="col">Name</TableHead>
            <TableHead scope="col" className={`${AMOUNT_COLUMN} text-right`}>
              Amount
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="@max-[28rem]:block">
          {shown.map((occurrence) => {
            const { rule, date } = occurrence;
            const account = accountById.get(rule.accountId);
            const state = occurrenceState(occurrence, today);
            const flow = rule.type === 'income' ? 'in' : 'out';
            return (
              <TableRow
                key={`${rule.id}-${date}`}
                className="@max-[28rem]:grid @max-[28rem]:grid-cols-[minmax(0,1fr)_10rem] @max-[28rem]:gap-x-3 @max-[28rem]:px-3 @max-[28rem]:py-2"
              >
                <TableCell className={`align-top whitespace-nowrap tabular-nums ${NARROW_CELL}`}>
                  <time dateTime={date} className="block">
                    {formatDate(date)}
                  </time>
                  <BadgeSlot state={state} className="@max-[28rem]:hidden" />
                </TableCell>
                {/*
                  The name stays on one line, cut short with "…"; the account and "no exchange rate" under it wrap
                  (`whitespace-normal` undoes the cell's `nowrap`), so a long account name is read whole and never
                  pushes the table wider than its card.
                */}
                <TableCell
                  className={`align-top whitespace-normal ${NARROW_CELL} @max-[28rem]:col-span-2 @max-[28rem]:row-start-2`}
                >
                  <span className="block truncate" title={rule.name}>
                    {rule.name}
                  </span>
                  <span className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 text-caption wrap-break-word text-muted-foreground">
                      {[account?.name, rule.refAmount === null && 'no exchange rate'].filter(Boolean).join(' · ')}
                    </span>
                    <BadgeSlot state={state} className="w-16 shrink-0 justify-end @min-[28rem]:hidden" />
                  </span>
                </TableCell>
                <TableCell
                  className={`text-right align-top ${NARROW_CELL} @max-[28rem]:col-start-2 @max-[28rem]:row-start-1`}
                >
                  {rule.refAmount !== null ? (
                    <Money amount={rule.refAmount} currency={currency} flow={flow} fit={AMOUNT_BOX} />
                  ) : account ? (
                    <Money amount={rule.amount} currency={account.currencyCode} flow={flow} fit={AMOUNT_BOX} />
                  ) : (
                    // No rate and no account: the amount's currency is unknown, so no amount is shown.
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">amount unknown</span>
                    </>
                  )}
                  {rule.variableAmount && <span className="block text-caption text-muted-foreground">Estimated</span>}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        {rest.length > 0 && (
          <TableFooter className="bg-transparent font-normal @max-[28rem]:block">
            <TableRow className="hover:bg-transparent @max-[28rem]:grid @max-[28rem]:grid-cols-[minmax(0,1fr)_10rem] @max-[28rem]:gap-x-3 @max-[28rem]:px-3 @max-[28rem]:py-2">
              {/*
                Below a 28rem table the link and its date take the row's whole width on the first line, the date after
                the link where it fits, and the sums go under them in their 10rem box: beside the box the link would
                break into three lines.
              */}
              <TableCell colSpan={2} className={`align-top whitespace-normal ${NARROW_CELL} @max-[28rem]:col-span-2`}>
                <Link
                  to="/recurring"
                  className="text-sm text-link underline underline-offset-4 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                >
                  {rest.length} more on Recurring
                </Link>
                <span className="block text-caption text-muted-foreground @max-[28rem]:ml-2 @max-[28rem]:inline-block">
                  through <time dateTime={through}>{formatDate(through)}</time>
                </span>
              </TableCell>
              <TableCell
                className={`text-right align-top ${NARROW_CELL} @max-[28rem]:col-start-2 @max-[28rem]:row-start-2`}
              >
                <Money amount={restOut.toFixed()} currency={currency} flow="out" fit={AMOUNT_BOX} />
                {!restIn.eq(0) && (
                  <span className="block text-sm">
                    <Money amount={restIn.toFixed()} currency={currency} flow="in" fit={AMOUNT_BOX} />
                  </span>
                )}
              </TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
      {unconverted > 0 && (
        <p className="text-sm text-muted-foreground">
          {unconverted} {unconverted === 1 ? 'payment' : 'payments'} in other currencies{' '}
          {unconverted === 1 ? 'is' : 'are'} not in the total or the chart: no exchange rate is stored yet.
        </p>
      )}
    </div>
  );
}

/** The "overdue" or "due soon" badge in a slot that is always there, so a badge that arrives later moves nothing. */
function BadgeSlot({ state, className }: { state: PaymentState; className?: string }) {
  return (
    <span data-slot="badge-slot" className={`flex h-5 items-center ${className ?? ''}`}>
      {state === 'overdue' && (
        <Badge variant="danger" className="py-0">
          overdue
        </Badge>
      )}
      {state === 'due-soon' && (
        <Badge variant="warning" className="py-0">
          due soon
        </Badge>
      )}
    </span>
  );
}

/** The strip's ticks: "Today" anchored at its start, day 15 in the middle and day 30 anchored at its end. */
function DayTick({
  x,
  y,
  payload,
  first,
  last,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value: string };
  first: string;
  last: string;
}) {
  const value = payload?.value ?? '';
  const anchor = value === first ? 'start' : value === last ? 'end' : 'middle';
  return (
    <text x={x} y={y} dy="0.71em" textAnchor={anchor} className="recharts-cartesian-axis-tick-value text-xs">
      {value === first ? 'Today' : formatDayMonth(value)}
    </text>
  );
}

/**
 * What goes out per day as 31 thin bars, today first. A day with an overdue payment is drawn in the expense colour,
 * one with a payment due soon in the warning colour, the others in `chart-1`; the table's badges say the same in
 * words. The chart takes no keyboard focus. Each day's figure is in the tooltip, and in a list after the chart that
 * only screen readers get (the table lists 5 payments); the Recurring page lists every payment.
 */
function PaymentStrip({ days, currency }: { days: PaymentDay[]; currency: string }) {
  // oxlint-disable-next-line mt/money-no-float -- sizes the bar; the figure shown comes from `text`, the decimal string
  const data = days.map((day) => ({ date: day.date, out: Number(day.out), text: day.out, state: day.state }));
  const first = days[0]!.date;
  const middle = days[Math.floor(days.length / 2)]!.date;
  const last = days[days.length - 1]!.date;
  return (
    <>
      <ChartContainer
        config={CHART_CONFIG}
        className="aspect-auto h-24 w-full"
        role="img"
        aria-label="Going out by day, next 30 days"
      >
        <BarChart
          data={data}
          accessibilityLayer={false}
          barCategoryGap="20%"
          margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
        >
          <XAxis
            dataKey="date"
            ticks={[first, middle, last]}
            interval={0}
            tickLine={false}
            axisLine={false}
            tick={<DayTick first={first} last={last} />}
          />
          <ReferenceLine y={0} stroke="var(--color-border)" />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(_value, _name, item) => (
                  <span className="flex w-full justify-between gap-4">
                    <span>Going out</span>
                    <Money amount={(item.payload as { text: string }).text} currency={currency} flow="out" />
                  </span>
                )}
                labelFormatter={(_label, payload) => {
                  const date = (payload?.[0]?.payload as { date?: string } | undefined)?.date;
                  return date ? formatDate(date) : null;
                }}
              />
            }
          />
          <Bar dataKey="out" radius={2} isAnimationActive={false} minPointSize={(value) => ((value ?? 0) > 0 ? 2 : 0)}>
            {data.map((day) => (
              <Cell key={day.date} fill={DAY_FILL[day.state ?? 'none']} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      <ul className="sr-only" aria-label="Going out by day">
        {days
          .filter((day) => !new Big(day.out).eq(0))
          .map((day) => (
            <li key={day.date}>
              <time dateTime={day.date}>{formatDate(day.date)}</time>:{' '}
              <Money amount={day.out} currency={currency} flow="out" />
              {day.state && `, ${STATE_WORDS[day.state]}`}
            </li>
          ))}
      </ul>
    </>
  );
}
