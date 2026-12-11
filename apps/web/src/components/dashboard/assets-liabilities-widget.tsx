import { Bar, BarChart, XAxis, YAxis } from 'recharts';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from '~/components/ui/chart';
import { sideRows, splitShares } from '~/lib/assets-liabilities';
import { formatPercent } from '~/lib/format';
import { cn } from '~/lib/utils';

import type { NetWorthHistoryDto, NetWorthPointDto, NetWorthSide } from '@mt/shared';

/** The colours the Net worth tab gives the two sides. */
const CONFIG = {
  assets: { label: 'Assets', color: 'var(--color-chart-income)' },
  liabilities: { label: 'Liabilities', color: 'var(--color-chart-expense)' },
} satisfies ChartConfig;

const SIDES: { side: NetWorthSide; swatch: string; empty: string }[] = [
  { side: 'assets', swatch: 'bg-chart-income', empty: 'Nothing held.' },
  { side: 'liabilities', swatch: 'bg-chart-expense', empty: 'Nothing owed.' },
];

/** A headline figure, as on Credit utilization: rows below a 34rem panel, three columns from 34rem. */
const FIGURE = 'flex items-center justify-between gap-3 @min-[34rem]/figures:block';
const FIGURE_VALUE =
  '@container min-w-0 flex-1 text-right text-lg leading-7 font-semibold @min-[34rem]/figures:text-left';

/**
 * Assets and liabilities, as of today whatever month shows: the two sides and the net worth they add up to, a bar of
 * how much is held against how much is owed, then each side's largest account types with their share of it. The two
 * lists sit side by side from a 40rem panel. While amounts are hidden the shares go and the bar is an empty track.
 */
export function AssetsLiabilitiesWidget({
  history,
}: {
  /** The net worth history of today alone; `null` when it could not be loaded. */
  history: NetWorthHistoryDto | null;
}) {
  const point = history?.points.at(-1);
  const currency = history?.currencyCode ?? '';

  return (
    <WidgetCard
      id="assets-liabilities"
      title="Assets and liabilities"
      action={<WidgetLink to="/analytics/net-worth" label="Open net worth history" />}
    >
      {!point ? (
        <WidgetEmpty>Assets and liabilities could not be loaded.</WidgetEmpty>
      ) : (
        <div className="@container grid grid-cols-[minmax(0,1fr)] gap-4">
          <div className="@container/figures">
            <dl className="grid grid-cols-[minmax(0,1fr)] gap-1 @min-[34rem]/figures:grid-cols-3 @min-[34rem]/figures:gap-4">
              {(
                [
                  ['Assets', point.assets],
                  ['Liabilities', point.liabilities],
                  ['Net worth', point.netWorth],
                ] as const
              ).map(([term, amount]) => (
                <div key={term} className={FIGURE}>
                  <dt className="text-sm text-muted-foreground">{term}</dt>
                  <dd className={FIGURE_VALUE}>
                    <Money amount={amount} currency={currency} fit="100cqi" />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <SplitBar point={point} currency={currency} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-4 @min-[40rem]:grid-cols-2">
            {SIDES.map(({ side, swatch, empty }) => (
              <SideList
                key={side}
                side={side}
                swatch={swatch}
                empty={empty}
                byCategory={point.byCategoryBySide[side]}
                currency={currency}
              />
            ))}
          </div>
        </div>
      )}
    </WidgetCard>
  );
}

/**
 * One bar of two segments, held and owed. The figures it draws are printed above it, so it is a named image. The
 * segments are sized by their shares; the tooltip prints the decimal strings through `Money`.
 */
function SplitBar({ point, currency }: { point: NetWorthPointDto; currency: string }) {
  const hidden = useAmountsHidden();
  const shares = splitShares(point.assets, point.liabilities);
  if (hidden || !shares) {
    return (
      <div
        role="img"
        aria-label={hidden ? 'Split hidden' : 'Nothing held or owed'}
        className="h-3 rounded-sm bg-fill"
      />
    );
  }
  return (
    <ChartContainer
      config={CONFIG}
      className="aspect-auto h-3 w-full overflow-visible"
      role="img"
      aria-label={`Assets ${formatPercent(shares.assets)}, liabilities ${formatPercent(shares.liabilities)}`}
    >
      <BarChart
        data={[shares]}
        layout="vertical"
        accessibilityLayer={false}
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
      >
        <XAxis type="number" domain={[0, 100]} hide />
        <YAxis type="category" hide />
        <ChartTooltip
          cursor={false}
          allowEscapeViewBox={{ y: true }}
          content={
            <ChartTooltipContent
              formatter={(_value, name) => (
                <span className="flex w-full justify-between gap-4">
                  <span>{CONFIG[name as NetWorthSide].label}</span>
                  <Money amount={point[name as NetWorthSide]} currency={currency} />
                </span>
              )}
              hideLabel
              hideIndicator
            />
          }
        />
        {SIDES.map(({ side }) => (
          <Bar key={side} dataKey={side} stackId="split" fill={`var(--color-${side})`} isAnimationActive={false} />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

/**
 * A side's account types: name, share and amount on one line from a 22rem list, and below that the amount on a line of
 * its own. The shares are left empty while amounts are hidden. Each cell is a line of a fixed height, aligned at the
 * top, so hiding amounts moves nothing.
 */
function SideList({
  side,
  swatch,
  empty,
  byCategory,
  currency,
}: {
  side: NetWorthSide;
  swatch: string;
  empty: string;
  byCategory: NetWorthPointDto['byCategoryBySide'][NetWorthSide];
  currency: string;
}) {
  const hidden = useAmountsHidden();
  const rows = sideRows(side, byCategory);
  const { label } = CONFIG[side];

  return (
    <div className="@container grid min-w-0 content-start gap-2">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-xs', swatch)} />
        {label}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul aria-label={`${label} by account type`} className="grid grid-cols-[minmax(0,1fr)] gap-2 text-sm">
          {rows.map((row) => (
            <li
              key={row.key}
              className="grid grid-cols-[minmax(0,1fr)_4rem] gap-x-2 @min-[22rem]:grid-cols-[minmax(0,1fr)_4rem_10rem]"
            >
              <span className="truncate" title={row.label}>
                {row.label}
              </span>
              <span className="h-5 text-right text-muted-foreground tabular-nums">
                {hidden ? null : row.share === null ? (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">no share</span>
                  </>
                ) : (
                  formatPercent(row.share)
                )}
              </span>
              <span className="@container col-span-2 block h-5 min-w-0 text-right @min-[22rem]:col-span-1">
                <Money amount={row.amount} currency={currency} fit="100cqi" />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
