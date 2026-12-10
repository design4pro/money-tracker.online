import Big from 'big.js';
import type { ReactNode } from 'react';
import { ChangeBadge } from '~/components/dashboard/net-worth-widget';
import { Money } from '~/components/money';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { formatChangePercent, formatPercent } from '~/lib/format';
import { formatRange } from '~/lib/report-range';

import { wholePercentChange } from '@mt/shared';
import type { CashFlowDto } from '@mt/shared';

/** A change in percentage points: "+27.5 pp", "−3 pp", "0 pp". */
const formatPoints = (points: number) => `${formatChangePercent(points).replace('%', '')} pp`;

const noPreviousData = <span className="text-caption text-muted-foreground">no previous data</span>;

/** An amount's change against the previous range's, in whole percent; none to give when that figure is 0. */
function amountChange(current: string, previous: string, tone?: 'cost'): ReactNode {
  const percent = wholePercentChange(new Big(current), new Big(previous));
  return percent === null ? noPreviousData : <ChangeBadge percent={percent} tone={tone} />;
}

/** The savings rate's change in percentage points. Nothing when this range has no rate. */
function rateChange(current: number | null, previous: number | null): ReactNode {
  if (previous === null) return noPreviousData;
  if (current === null) return null;
  return <ChangeBadge percent={new Big(current).minus(previous).toNumber()} format={formatPoints} />;
}

/**
 * How the report range went: income, expenses, net and savings rate, each with its change against the previous range,
 * which the card writes out.
 */
export function CashFlowSummary({ cashFlow }: { cashFlow: CashFlowDto }) {
  const currency = cashFlow.currencyCode ?? '';
  const { totals, previousTotals: before } = cashFlow;
  const rate = totals.savingsRate;
  const figures: { label: string; value: ReactNode; change: ReactNode }[] = [
    {
      label: 'Income',
      value: <Money amount={totals.income} currency={currency} flow="in" fit="100cqi" />,
      change: amountChange(totals.income, before.income),
    },
    {
      label: 'Expenses',
      value: <Money amount={totals.expense} currency={currency} flow="out" fit="100cqi" />,
      change: amountChange(totals.expense, before.expense, 'cost'),
    },
    {
      label: 'Net',
      value: <Money amount={totals.net} currency={currency} change fit="100cqi" />,
      change: amountChange(totals.net, before.net),
    },
    {
      label: 'Savings rate',
      value:
        rate === null ? (
          <>
            <span aria-hidden="true">-</span>
            <span className="sr-only">no income</span>
          </>
        ) : rate < 0 ? (
          // Spending more than came in: the true minus, as on every other figure.
          formatChangePercent(rate)
        ) : (
          formatPercent(rate)
        ),
      change: rateChange(rate, before.savingsRate),
    },
  ];

  return (
    <Card variant="layer" role="region" aria-labelledby="summary-title" className="min-w-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="summary-title" className="text-lg">
          Summary
        </CardTitle>
        <CardDescription>vs {formatRange({ from: cashFlow.previousFrom, to: cashFlow.previousTo })}</CardDescription>
      </CardHeader>
      {/* The container is a wrapper: a container query never applies to the container itself. */}
      <CardContent className="@container">
        <dl className="grid grid-cols-[minmax(0,1fr)] gap-4 @min-[24rem]:grid-cols-2 @min-[52rem]:grid-cols-4">
          {figures.map(({ label, value, change }) => (
            <div key={label} className="grid content-start justify-items-start gap-1">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              {/* The figure's box is as wide as its column whatever the amount, so hiding amounts moves nothing. */}
              <dd className="@container w-full min-w-0 text-lg leading-7 font-semibold tabular-nums">{value}</dd>
              {change && <dd>{change}</dd>}
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
