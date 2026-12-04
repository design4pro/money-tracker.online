import { Meter } from '~/components/dashboard/meter';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty, WidgetMore } from '~/components/dashboard/widget-empty';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { formatDate } from '~/lib/format';
import { dashboardGoals, PROGRESS_HIDDEN, PROGRESS_TEXT } from '~/lib/goal-progress';

import type { GoalDto } from '@mt/shared';

/**
 * Goals: the active goals' progress toward their targets, those past their date first, at most 6. Two columns of
 * goals from a 36rem panel. Each goal is its name, its bar with the percentage, "{backed} of {target}" (on two lines
 * below a 22rem goal), and its status with the target date. The goals are now's, whatever the month.
 */
export function GoalsWidget({ goals }: { goals: GoalDto[] }) {
  const hidden = useAmountsHidden();
  const { shown, more } = dashboardGoals(goals);

  return (
    <WidgetCard id="goals" title="Goals" action={<WidgetLink to="/goals" label="Open goals" />}>
      {shown.length === 0 ? (
        <WidgetEmpty link={{ to: '/goals', label: 'Set a goal' }}>No active goals.</WidgetEmpty>
      ) : (
        <div className="@container grid grid-cols-[minmax(0,1fr)] gap-4">
          <p id="goals-caption" className="text-sm text-muted-foreground">
            Active goals
          </p>
          <ul aria-labelledby="goals-caption" className="grid gap-x-6 gap-y-5 @xl:grid-cols-2">
            {shown.map((goal) => (
              <li key={goal.id} className="@container grid min-w-0 gap-1">
                <p className="truncate font-medium" title={goal.name}>
                  {goal.name}
                </p>
                <Meter label={`${goal.name}: progress`} share={goal.percent} />
                <p className="grid grid-cols-[minmax(0,1fr)] gap-x-2 text-sm @min-[22rem]:grid-cols-2">
                  <span className="@container block min-w-0">
                    <Money amount={goal.backed} currency={goal.currencyCode} fit="100cqi" />
                  </span>{' '}
                  <span className="flex min-w-0 items-baseline gap-1">
                    <span className="shrink-0 text-muted-foreground">of</span>{' '}
                    <span className="@container block min-w-0 flex-1">
                      <Money amount={goal.targetAmount} currency={goal.currencyCode} fit="100cqi" />
                    </span>
                  </span>
                </p>
                <p className="flex justify-between gap-2 text-caption text-muted-foreground">
                  <span className="min-w-0 flex-1 truncate">
                    {hidden && goal.progress !== 'no_accounts' ? PROGRESS_HIDDEN : PROGRESS_TEXT[goal.progress]}
                  </span>
                  {goal.targetDate && (
                    <span className="shrink-0">
                      Target <time dateTime={goal.targetDate}>{formatDate(goal.targetDate)}</time>
                    </span>
                  )}
                </p>
                {goal.accounts.some((account) => account.rateMissing) && (
                  <p className="text-caption text-muted-foreground">
                    An account has no exchange rate yet and counts as zero.
                  </p>
                )}
              </li>
            ))}
          </ul>
          {more > 0 && (
            <div>
              <WidgetMore count={more} page="Goals" to="/goals" />
            </div>
          )}
        </div>
      )}
    </WidgetCard>
  );
}
