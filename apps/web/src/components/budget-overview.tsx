import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Meter, type MeterTone } from '~/components/dashboard/meter';
import { FormError } from '~/components/form-error';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Textarea } from '~/components/ui/textarea';
import { apiSend } from '~/lib/api-client';
import { formatCount } from '~/lib/format';
import { monthLabel } from '~/lib/months';
import { cn } from '~/lib/utils';

import { BUDGET_NOTE_MAX } from '@mt/shared';
import type { BudgetDto, BudgetPaceDto } from '@mt/shared';

/** "Day 12 of 31 · 19 days left"; a month that has not started reads "Not started · 31 days". */
export function paceDayLine({ day, days, daysLeft }: BudgetPaceDto): string {
  if (day === 0) return `Not started · ${days} days`;
  const left = daysLeft === 0 ? 'no days left' : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;
  return `Day ${day} of ${days} · ${left}`;
}

/** The pace's state in words, with its colour; the words alone carry the meaning. */
function paceState({ state, basis }: BudgetPaceDto): { words: string; tone: string } {
  switch (state) {
    case 'over':
      return { words: 'Overspent', tone: 'text-danger' };
    case 'ahead':
      return {
        words: basis === 'history' ? 'Spending ahead of the usual pace' : 'Spending ahead of time elapsed',
        tone: 'text-warning',
      };
    case 'ok':
      return { words: 'Spending on pace', tone: 'text-muted-foreground' };
    default:
      return { words: 'Nothing assigned yet', tone: 'text-muted-foreground' };
  }
}

const SPENT_TONE: Record<NonNullable<BudgetPaceDto['state']>, MeterTone> = {
  over: 'expense',
  ahead: 'warning',
  ok: 'income',
};

/** A section of the overview: a region named by its heading. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid min-w-0 content-start gap-3">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * The month's breakdown, `Carried in + Assigned − Spent = Left`: one row per figure, the operator before its label,
 * the amount in a 10rem box on the right, so an amount never truncates. The result is body text in medium weight,
 * and the others are muted; Left is in the danger colour when negative (`Money`).
 */
function Breakdown({ budget }: { budget: BudgetDto }) {
  const currency = budget.currencyCode ?? '';
  const rows = [
    { sign: '', label: 'Carried in', amount: budget.totals.carriedIn },
    { sign: '+', label: 'Assigned', amount: budget.totals.assigned },
    { sign: '−', label: 'Spent', amount: budget.totals.spent },
    { sign: '=', label: 'Left', amount: budget.totals.remaining, result: true },
  ];
  return (
    <dl className="grid gap-1.5 text-sm">
      {rows.map(({ sign, label, amount, result }) => (
        <div
          key={label}
          className={cn(
            'grid grid-cols-[minmax(0,1fr)_10rem] items-baseline gap-x-3',
            result ? 'border-t pt-1.5 font-medium' : 'text-muted-foreground',
          )}
        >
          <dt className="flex min-w-0 gap-2">
            <span aria-hidden="true" className="w-3 shrink-0 text-center">
              {sign}
            </span>{' '}
            <span className="truncate">{label}</span>
          </dt>{' '}
          <dd className={cn('text-right', result && 'text-foreground')}>
            <Money amount={amount} currency={currency} fit={AMOUNT_BOX} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The spending pace: the share of the month's funding spent and the share usually spent by today (or the share of the
 * month elapsed), as two bars with their percents, then the day line and the state in words. While amounts are hidden
 * the bars are empty, the percents go and the state reads "Pace hidden", as on Goals; the day line stays.
 */
function Pace({ pace }: { pace: BudgetPaceDto }) {
  const hidden = useAmountsHidden();
  const expected = pace.basis === 'history' ? 'Usually by today' : 'Time elapsed';
  const state = hidden ? { words: 'Pace hidden', tone: 'text-muted-foreground' } : paceState(pace);
  return (
    <div className="grid gap-3 text-sm">
      <div className="grid gap-1">
        <span>Spent</span>
        <Meter
          label="Spent"
          share={pace.spentPercent}
          tone={pace.state ? SPENT_TONE[pace.state] : 'income'}
          valueText="nothing assigned"
        />
      </div>
      <div className="grid gap-1">
        <span>{expected}</span>
        <Meter label={expected} share={pace.expectedPercent} tone="neutral" valueText="nothing assigned" />
      </div>
      <p className="text-caption text-muted-foreground">{paceDayLine(pace)}</p>
      <p className={state.tone}>{state.words}</p>
    </div>
  );
}

/** The month's note: a field with its count, saved with "Save note"; an empty note is deleted. */
function MonthNote({ budget, onChanged }: { budget: BudgetDto; onChanged: () => void | Promise<void> }) {
  const id = useId();
  const saved = budget.note ?? '';
  const [draft, setDraft] = useState(saved);
  // A newly saved note, or another month's, replaces the draft.
  const [base, setBase] = useState(saved);
  if (base !== saved) {
    setBase(saved);
    setDraft(saved);
  }
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setStatus(null);
    try {
      await apiSend('PUT', `/api/budget/notes/${budget.month}`, { note: draft });
      setStatus(draft.trim() ? 'Note saved.' : 'Note removed.');
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="grid gap-2">
      <Textarea
        name="note"
        aria-label={`Note for ${monthLabel(budget.month)}`}
        aria-describedby={`${id}-count`}
        maxLength={BUDGET_NOTE_MAX}
        rows={3}
        className="max-h-48 min-h-20"
        value={draft}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
          setStatus(null);
        }}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="submit" variant="outline" disabled={pending}>
          Save note
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
        <span id={`${id}-count`} className="ml-auto text-caption text-muted-foreground tabular-nums">
          {formatCount(draft.length)}/{formatCount(BUDGET_NOTE_MAX)}
        </span>
      </div>
      <FormError message={error} />
    </form>
  );
}

/**
 * The period overview above the budget's lines: the breakdown, the spending pace and the month's note, in one card.
 * One column, three from a 48rem card; never a side panel, since the table needs the page's width.
 */
export function BudgetOverview({ budget, onChanged }: { budget: BudgetDto; onChanged: () => void | Promise<void> }) {
  return (
    <Card className="@container mb-6 gap-0 py-0">
      <div className="grid gap-6 p-4 sm:p-6 @3xl:grid-cols-3 @3xl:gap-8">
        <Section title="Breakdown">
          <Breakdown budget={budget} />
        </Section>
        <Section title="Spending pace">
          <Pace pace={budget.pace} />
        </Section>
        <Section title="Note">
          <MonthNote key={budget.month} budget={budget} onChanged={onChanged} />
        </Section>
      </div>
    </Card>
  );
}
