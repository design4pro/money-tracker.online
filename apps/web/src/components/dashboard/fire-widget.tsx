import type { ReactNode } from 'react';
import { FireRing } from '~/components/charts';
import { WidgetCard } from '~/components/dashboard/widget-card';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { formatPercent } from '~/lib/format';
import { monthLabelShort } from '~/lib/months';

import {
  FIRE_HORIZON_MONTHS,
  FIRE_MIN_SEED_MONTHS,
  FIRE_UNREACHABLE_MONTHS,
  type FireDto,
  type FireMilestoneDto,
  type FireTargetType,
} from '@mt/shared/fire';

/** Classes of the table's list layout, below a 21rem table: two lines per row, the figure on the second. */
const LIST = '@max-[21rem]:p-0';

const TYPE_NAME: Record<FireTargetType, string> = { lean: 'Lean', regular: 'Regular', fat: 'Fat' };

const HORIZON_YEARS = FIRE_HORIZON_MONTHS / 12;
const NOT_WITHIN = `not within ${HORIZON_YEARS} years`;
const NOT_WITHIN_CAPITAL = `N${NOT_WITHIN.slice(1)}`;

/** "13 yr 4 mo", "7 mo" or "5 yr" for a number of months. */
function duration(years: number, months: number): string {
  return [years > 0 && `${years} yr`, (months > 0 || years === 0) && `${months} mo`].filter(Boolean).join(' ');
}

/** "{pct}% · {Mon yyyy}", or "{pct}% · not within 50 years" when the milestone is out of the horizon. */
function milestoneText(milestone: FireMilestoneDto): string {
  return `${milestone.pct}% · ${milestone.date ? monthLabelShort(milestone.date) : NOT_WITHIN}`;
}

interface FigureRow {
  key: string;
  label: string;
  caption?: string;
  /** An amount in the base currency, printed through `Money`; otherwise `text`. */
  amount?: string;
  text?: string;
  /** A ready-made value, such as the mask of a hidden figure. */
  node?: ReactNode;
}

/**
 * The figures behind the ring as a table with a fixed layout, so hiding amounts moves nothing. Below a 21rem table
 * (a phone) each row takes two lines: the name with its caption, then the figure in a box as wide as the row.
 */
function FigureTable({ rows, currency }: { rows: FigureRow[]; currency: string }) {
  return (
    <Table aria-label="FIRE figures" className="table-fixed @max-[21rem]:block">
      <TableHeader className="sr-only">
        <TableRow>
          <TableHead scope="col">Figure</TableHead>
          <TableHead scope="col">Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="@max-[21rem]:block">
        {rows.map((row) => (
          <TableRow
            key={row.key}
            className="@max-[21rem]:grid @max-[21rem]:grid-cols-[minmax(0,1fr)] @max-[21rem]:gap-y-0.5 @max-[21rem]:px-2 @max-[21rem]:py-2"
          >
            <TableHead scope="row" className={`${LIST} font-normal whitespace-normal @max-[21rem]:h-auto`}>
              <span className="block">{row.label}</span>
              {row.caption && <span className="block text-caption text-muted-foreground">{row.caption}</span>}
            </TableHead>
            <TableCell className={`${AMOUNT_COLUMN} text-right whitespace-normal ${LIST}`}>
              {row.node ??
                (row.amount === undefined ? (
                  row.text
                ) : (
                  <Money amount={row.amount} currency={currency} fit={AMOUNT_BOX} />
                ))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** A hidden figure that is not an amount: dots for sighted users, "hidden" for screen readers. */
const MASKED = (
  <>
    <span aria-hidden className="text-subtle">
      ••••
    </span>
    <span className="sr-only">hidden</span>
  </>
);

/**
 * The rows while amounts are hidden: the same in every state, so the table gives away neither progress nor whether
 * the target is reached or out of reach. Every figure is masked, the time to FIRE and the milestone included.
 */
function hiddenRows(fire: FireDto): FigureRow[] {
  const type = TYPE_NAME[fire.assumptions.targetType];
  const rate = formatPercent(fire.assumptions.withdrawalRatePct);
  return [
    { key: 'saved', label: 'Saved (net worth)', amount: fire.saved },
    { key: 'target', label: `${type} FIRE number`, caption: `At ${rate} withdrawal`, amount: fire.target! },
    { key: 'time', label: 'Time to FIRE', node: MASKED },
    { key: 'milestone', label: 'Next milestone', node: MASKED },
    {
      key: 'spending',
      label: 'Annual spending',
      caption: `Average of ${fire.monthsUsed} months × 12`,
      amount: fire.annualSpending!,
    },
    {
      key: 'saving',
      label: 'Monthly saving',
      caption: `Average of ${fire.monthsUsed} months`,
      amount: fire.monthlyContribution,
    },
  ];
}

/** The rows of a plan that has a target. */
function rowsFor(fire: FireDto): FigureRow[] {
  const type = TYPE_NAME[fire.assumptions.targetType];
  const rate = formatPercent(fire.assumptions.withdrawalRatePct);
  const rows: FigureRow[] = [
    { key: 'saved', label: 'Saved (net worth)', amount: fire.saved },
    { key: 'target', label: `${type} FIRE number`, caption: `At ${rate} withdrawal`, amount: fire.target! },
  ];
  if (fire.reached) {
    rows.push({
      key: 'income',
      label: 'Monthly income supported',
      caption: `At ${rate} withdrawal`,
      amount: fire.reached.monthlyIncome,
    });
  } else {
    const { eta } = fire;
    rows.push({
      key: 'time',
      label: 'Time to FIRE',
      text: eta
        ? [duration(eta.years, eta.remainingMonths), monthLabelShort(eta.date), eta.age !== null && `at ${eta.age}`]
            .filter(Boolean)
            .join(' · ')
        : NOT_WITHIN_CAPITAL,
    });
    if (fire.unreachable) {
      rows.push({
        key: 'needed',
        label: 'Saving needed',
        caption: `To reach it in ${FIRE_UNREACHABLE_MONTHS / 12} years`,
        amount: fire.unreachable.requiredMonthlyContribution,
      });
    }
    if (fire.nextMilestone) {
      rows.push({ key: 'milestone', label: 'Next milestone', text: milestoneText(fire.nextMilestone) });
    }
  }
  rows.push(
    {
      key: 'spending',
      label: 'Annual spending',
      caption: `Average of ${fire.monthsUsed} months × 12`,
      amount: fire.annualSpending!,
    },
    {
      key: 'saving',
      label: 'Monthly saving',
      caption: `Average of ${fire.monthsUsed} months`,
      amount: fire.monthlyContribution,
    },
  );
  return rows;
}

const WARNING_TEXT: Record<FireDto['warnings'][number], string> = {
  'return-below-inflation':
    'The expected return is not above inflation, so savings do not grow in real terms. Change it in the assumptions.',
  'contribution-clamped': 'You spent more than you earned on average, so the projection assumes no monthly saving.',
};

/**
 * FIRE progress: how far the net worth ("Saved") is from the FIRE number, as a ring with the percentage in its
 * centre, and the figures behind it as a table (ADR-0006). The ring and its percentage are progress, so while amounts
 * are hidden the ring is an empty track and the centre reads "••••"; the table shows the same rows in every state, with the time to FIRE and the milestone masked too. A
 * plan without a target shows one sentence instead: nothing to measure yet, or fewer than 3 months of income and
 * expenses. `fire` is null when the plan could not be loaded. The ring sits above the table and beside it from a
 * 42rem panel.
 */
export function FireWidget({
  fire,
  currency,
  action,
}: {
  fire: FireDto | null;
  currency: string;
  /** The widget's control in the header, such as the assumptions button. */
  action?: ReactNode;
}) {
  const hidden = useAmountsHidden();
  const card = (children: ReactNode) => (
    <WidgetCard id="fire" title="FIRE progress" action={action}>
      {children}
    </WidgetCard>
  );

  if (!fire) return card(<WidgetEmpty>The FIRE progress could not be loaded.</WidgetEmpty>);
  if (fire.status === 'no-data') {
    return card(
      <WidgetEmpty link={{ to: '/accounts', label: 'Open Accounts' }}>
        Add an account with a balance to see how far you are from FIRE.
      </WidgetEmpty>,
    );
  }
  if (fire.status === 'needs-spending') {
    return card(
      <WidgetEmpty link={{ to: '/transactions', label: 'Add a transaction' }}>
        {fire.monthsUsed < FIRE_MIN_SEED_MONTHS ? (
          <>
            FIRE needs {FIRE_MIN_SEED_MONTHS} months of income and expenses.
            <span className="block">
              {fire.monthsUsed} of {FIRE_MIN_SEED_MONTHS} months so far.
            </span>
          </>
        ) : (
          `No expenses were recorded in the last ${fire.monthsUsed} months, so there is no spending to plan on.`
        )}
      </WidgetEmpty>,
    );
  }

  const type = TYPE_NAME[fire.assumptions.targetType];
  const pct = fire.progressPct ?? 0;
  // Hidden amounts hide the ring, so the status that would give the progress away goes too.
  const status = hidden
    ? null
    : fire.status === 'reached'
      ? `${type} FIRE reached`
      : fire.status === 'unreachable'
        ? 'Out of reach at this pace'
        : null;
  return card(
    <div className="@container">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 @2xl:grid-cols-[auto_minmax(0,40rem)] @2xl:items-center @2xl:justify-center @2xl:gap-x-10">
        <div className="grid justify-items-center gap-2">
          <FireRing
            pct={pct}
            hidden={hidden}
            label={hidden ? 'FIRE progress hidden' : `FIRE progress: ${formatPercent(pct)} of the FIRE number`}
          >
            {hidden ? (
              <span className="text-3xl leading-9 font-semibold text-subtle">••••</span>
            ) : (
              <span className="text-3xl leading-9 font-semibold tabular-nums">{formatPercent(pct)}</span>
            )}
            <span className="text-caption text-muted-foreground">of FIRE number</span>
          </FireRing>
          {status && <p className="text-center text-sm font-medium">{status}</p>}
        </div>
        <div className="@container grid min-w-0 gap-3">
          <FigureTable rows={hidden ? hiddenRows(fire) : rowsFor(fire)} currency={currency} />
          {fire.warnings.map((warning) => (
            <p key={warning} className="text-sm text-muted-foreground">
              {WARNING_TEXT[warning]}
            </p>
          ))}
        </div>
      </div>
    </div>,
  );
}
