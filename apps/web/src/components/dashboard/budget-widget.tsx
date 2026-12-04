import Big from 'big.js';
import { Meter } from '~/components/dashboard/meter';
import { ProgressRows } from '~/components/dashboard/progress-rows';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty, WidgetMore } from '~/components/dashboard/widget-empty';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { budgetTone, dashboardLines, hasBudget, lineProgress } from '~/lib/budget-progress';
import { monthLabel } from '~/lib/months';

import type { BudgetDto } from '@mt/shared';

/**
 * Budget: the chosen month's budget. The headline is what is left of it (or overspent) with a bar of the share spent,
 * then the lines, those over their budget first, at most 6. An overspent line says so in words and with a minus sign,
 * not only in colour. While amounts are hidden the caption always reads "Left in …", so it gives nothing away.
 */
export function BudgetWidget({ budget, month }: { budget: BudgetDto | null; month: string }) {
  const hidden = useAmountsHidden();
  const label = monthLabel(month);
  const search = { month };

  let body;
  if (budget === null) {
    body = <WidgetEmpty>The budget could not be loaded.</WidgetEmpty>;
  } else if (!hasBudget(budget.lines)) {
    body = <WidgetEmpty link={{ to: '/budget', search, label: 'Set up a budget' }}>No budget for {label}.</WidgetEmpty>;
  } else {
    const currency = budget.currencyCode ?? '';
    const total = lineProgress(budget.totals);
    const { shown, more } = dashboardLines(budget.lines);
    const overspent = !hidden && new Big(budget.totals.remaining).lt(0);
    body = (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="@container">
          <p className="text-sm text-muted-foreground">
            {overspent ? 'Overspent' : 'Left'} in {label}
          </p>
          <p className="@container text-3xl leading-9 font-semibold">
            <Money amount={budget.totals.remaining} currency={currency} fit="100cqi" fitMin="14px" />
          </p>
          <div className="mt-2">
            <Meter label="Budget: share spent" share={total.share} tone={budgetTone(total)} valueText="no budget set" />
          </div>
        </div>
        <ProgressRows
          label={`Budget lines, ${label}`}
          nameColumn="Line"
          columns={['Spent', 'Budget', 'Left']}
          rows={shown.map((line) => {
            const progress = lineProgress(line);
            return {
              id: line.id,
              name: line.name,
              meter: {
                label: `${line.name}: share of budget spent`,
                share: progress.share,
                tone: budgetTone(progress),
                valueText: 'no budget set',
              },
              currency,
              amounts: [line.spent, progress.budget, line.remaining],
              status: progress.over ? 'overspent' : null,
            };
          })}
        />
        {(more > 0 || !new Big(budget.unbudgeted).eq(0)) && (
          <div className="grid justify-items-start gap-1">
            <WidgetMore count={more} page="Budget" to="/budget" search={search} />
            {!new Big(budget.unbudgeted).eq(0) && (
              <p className="justify-self-stretch text-sm text-muted-foreground">
                Not in any line: <Money amount={budget.unbudgeted} currency={currency} />
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <WidgetCard id="budget" title="Budget" action={<WidgetLink to="/budget" search={search} label="Open budget" />}>
      {body}
    </WidgetCard>
  );
}
