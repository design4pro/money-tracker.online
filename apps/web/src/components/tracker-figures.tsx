import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, Money } from '~/components/money';
import { trackerStatusWord } from '~/lib/trackers';
import { cn } from '~/lib/utils';

import type { TrackerDto } from '@mt/shared';

/** A labelled amount in a 10rem box, as the list summary's, so Hide amounts never changes where the line wraps. */
function Figure({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="w-40">
      <div className="text-caption text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

/**
 * The filtered tracker's own figures above the list's totals on `/transactions?trackerId=`. They count by the
 * tracker's rules (only the parts of a split in its categories, no planned or excluded rows), while the list's totals
 * add up every listed transaction whole; their labels and the note under them say so, so the two never look
 * contradictory.
 */
export function TrackerFigures({ tracker }: { tracker: TrackerDto }) {
  const hidden = useAmountsHidden();
  const currency = tracker.baseCurrencyCode ?? tracker.limit?.currencyCode ?? null;
  const status = hidden ? null : trackerStatusWord(tracker);
  return (
    <div className="@container mb-4">
      <div
        role="group"
        aria-label={`Tracker ${tracker.name}`}
        className="flex flex-wrap items-end gap-x-4 gap-y-2 text-sm"
      >
        <span className="w-full truncate py-0.5 font-medium @3xl:w-auto @3xl:max-w-64" title={tracker.name}>
          Tracker {tracker.name}
        </span>
        <Figure label="Tracker spent">
          {currency ? (
            <Money amount={tracker.spent} currency={currency} fit={AMOUNT_BOX} className="text-inherit" />
          ) : (
            '—'
          )}
        </Figure>
        {tracker.limit && (
          <>
            <Figure label="Limit">
              <Money amount={tracker.limit.amount} currency={tracker.limit.currencyCode} fit={AMOUNT_BOX} />
            </Figure>
            <Figure
              label={
                <>
                  Left
                  {status && (
                    <span className={cn('ml-2', status.danger ? 'text-danger' : 'text-muted-foreground')}>
                      {status.text}
                    </span>
                  )}
                </>
              }
            >
              {tracker.left !== null && currency ? (
                <Money amount={tracker.left} currency={currency} fit={AMOUNT_BOX} />
              ) : (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">unknown</span>
                </>
              )}
            </Figure>
          </>
        )}
      </div>
      <p className="mt-2 max-w-prose text-caption text-muted-foreground">
        {tracker.autoAdd
          ? 'The tracker counts a split transaction only by its parts in the tracker’s categories, and leaves out planned and excluded transactions. The totals below add up every listed transaction whole.'
          : 'The tracker leaves out planned and excluded transactions. The totals below add up every listed transaction.'}
      </p>
    </div>
  );
}
