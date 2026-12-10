import { useNavigate } from '@tanstack/react-router';
import Big from 'big.js';
import { CashFlowTable, chartMonths, monthRows } from '~/components/cash-flow-table';
import { TrendChart } from '~/components/charts';
import { ChangeBadge } from '~/components/dashboard/net-worth-widget';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { Money } from '~/components/money';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { percentChange, savingsRate } from '~/lib/dashboard-figures';
import { formatChangePercent, formatPercent } from '~/lib/format';
import { monthLabel } from '~/lib/months';

import type { OverviewDto } from '@mt/shared';

/**
 * A figure of the month. Below a 34rem panel the figures are rows, the name on the left and the figure on the right;
 * from 34rem they are three columns, each at least 10.5rem wide, room for 12 digits at the 12px floor of `fit`. The
 * figure's box is as wide as its row or column whatever the amount, so hiding amounts moves nothing.
 */
const FIGURE = 'flex items-center justify-between gap-3 @min-[34rem]/figures:block';
const FIGURE_VALUE =
  '@container min-w-0 flex-1 text-right text-lg leading-7 font-semibold @min-[34rem]/figures:text-left';

/**
 * Cash flow: the chosen month's net result and how it compares with the month before, its income, expenses and the
 * share of income saved, then income and expenses of the last 6 or 12 months as a chart and the same figures as a
 * table. The 6M/12M switch sets `months` in the URL, so a reload or a shared link keeps it.
 */
export function CashFlowWidget({ overview, months }: { overview: OverviewDto; months?: 12 }) {
  const navigate = useNavigate();
  const currency = overview.currencyCode ?? '';
  const { totals } = overview;
  const index = overview.trend.findIndex((m) => m.month === overview.month);
  const previous = index > 0 ? overview.trend[index - 1] : undefined;
  const change = previous ? percentChange(totals.net, previous.net) : null;
  const saved = savingsRate(totals.income, totals.net);
  const quiet = overview.trend.every((m) => new Big(m.income).eq(0) && new Big(m.expense).eq(0));

  return (
    <WidgetCard
      id="cash-flow"
      title="Cash flow"
      action={
        <>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Months shown"
            value={months === 12 ? '12' : '6'}
            onValueChange={(value) => {
              // Radix sends an empty value when the item that is on is pressed again; one item always stays on.
              if (!value) return;
              // The page stays where it is, so the toggle keeps its place on screen with the focus on it.
              void navigate({
                to: '/dashboard',
                search: (prev) => ({ ...prev, months: value === '12' ? 12 : undefined }),
                resetScroll: false,
              });
            }}
          >
            <ToggleGroupItem value="6" aria-label="6 months">
              6M
            </ToggleGroupItem>
            <ToggleGroupItem value="12" aria-label="12 months">
              12M
            </ToggleGroupItem>
          </ToggleGroup>
          <WidgetLink to="/analytics" search={{ month: overview.month }} label="Open analytics" />
        </>
      }
    >
      <div className="@container grid grid-cols-[minmax(0,1fr)] gap-6">
        <div className="grid gap-4">
          {/*
            The net result's line has a fixed height and its box takes the width the badge leaves, so a long amount
            shrinks by its length (never below 14px) and "••••" takes its place without moving the badge. Below a 24rem
            panel the badge goes on a line of its own under the figure, so the figure has the panel's whole width: 12
            digits with sign and code need 193px at 14px. From 24rem the badge sits beside the figure while the figure
            keeps at least 12.25rem (196px); a change too large for that (a net result that grew from nearly nothing)
            wraps the badge to its own line, at the right as before. The wrap depends on the badge's width only, never
            on the amount, so hiding amounts moves nothing.
          */}
          <div className="grid gap-2 @min-[24rem]:flex @min-[24rem]:flex-wrap @min-[24rem]:items-end @min-[24rem]:gap-x-4">
            <div className="min-w-0 @min-[24rem]:flex-[1_1_12.25rem]">
              <p className="text-sm text-muted-foreground">{monthLabel(overview.month)}</p>
              <p className="@container text-3xl leading-9 font-semibold">
                <Money amount={totals.net} currency={currency} change fit="100cqi" fitMin="14px" />
              </p>
            </div>
            {change !== null && (
              <div className="flex items-center gap-2 @min-[24rem]:ml-auto @min-[24rem]:grid @min-[24rem]:shrink-0 @min-[24rem]:justify-items-end @min-[24rem]:gap-1 @min-[24rem]:pb-1">
                <ChangeBadge percent={change} />
                <span className="text-caption text-muted-foreground">vs previous month</span>
              </div>
            )}
          </div>
          {/* The container is a wrapper: a container query never applies to the container itself. */}
          <div className="@container/figures">
            <dl className="grid grid-cols-[minmax(0,1fr)] gap-1 @min-[34rem]/figures:grid-cols-3 @min-[34rem]/figures:gap-4">
              <div className={FIGURE}>
                <dt className="text-sm text-muted-foreground">Income</dt>
                <dd className={FIGURE_VALUE}>
                  <Money amount={totals.income} currency={currency} flow="in" fit="100cqi" />
                </dd>
              </div>
              <div className={FIGURE}>
                <dt className="text-sm text-muted-foreground">Expenses</dt>
                <dd className={FIGURE_VALUE}>
                  <Money amount={totals.expense} currency={currency} flow="out" fit="100cqi" />
                </dd>
              </div>
              <div className={FIGURE}>
                <dt className="text-sm text-muted-foreground">Saved</dt>
                <dd className={`${FIGURE_VALUE} tabular-nums`}>
                  {saved === null ? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">no income</span>
                    </>
                  ) : saved < 0 ? (
                    // Spending more than came in: the true minus, as on every other figure.
                    formatChangePercent(saved)
                  ) : (
                    formatPercent(saved)
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </div>
        {quiet ? (
          <WidgetEmpty link={{ to: '/transactions', label: 'Add one on Transactions' }}>
            No income or expenses in the last {overview.trend.length} months.
          </WidgetEmpty>
        ) : (
          <>
            <TrendChart periods={chartMonths(overview.trend)} currency={currency} className="h-48" />
            <CashFlowTable rows={monthRows(overview.trend)} currency={currency} />
          </>
        )}
      </div>
    </WidgetCard>
  );
}
