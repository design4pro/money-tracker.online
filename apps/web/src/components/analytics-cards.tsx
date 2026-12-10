import { CashFlowTable } from '~/components/cash-flow-table';
import { TrendChart } from '~/components/charts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '~/components/ui/card';
import { formatRange, labelPeriods } from '~/lib/report-range';

import { categoryPath } from '@mt/shared';
import type { CashFlowDto, CategoryDto } from '@mt/shared';

/** Category names by id, with "No category" for spending without one. */
export function categoryName(categories: CategoryDto[]) {
  return (categoryId: string | null) => (categoryId ? categoryPath(categoryId, categories) : 'No category');
}

/** Income and expenses per period of a report range: a chart, then the same figures as a table. */
export function CashFlowCard({ cashFlow }: { cashFlow: CashFlowDto }) {
  const currency = cashFlow.currencyCode ?? '';
  const periods = labelPeriods(cashFlow);

  return (
    <Card variant="layer" aria-labelledby="cash-flow-title" className="min-w-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="cash-flow-title" className="text-lg">
          Cash flow
        </CardTitle>
        <CardDescription>{formatRange(cashFlow)}</CardDescription>
      </CardHeader>
      <CardContent className="@container grid grid-cols-[minmax(0,1fr)] gap-6">
        {/* The card spans the page, so the chart gets more height to keep its bars from looking flat. */}
        <TrendChart
          periods={periods.map((p) => ({ ...p, label: p.axisLabel }))}
          currency={currency}
          label={`Income and expenses by ${cashFlow.granularity} chart`}
          className="md:h-72"
        />
        <CashFlowTable rows={periods} currency={currency} granularity={cashFlow.granularity} bars />
      </CardContent>
    </Card>
  );
}
