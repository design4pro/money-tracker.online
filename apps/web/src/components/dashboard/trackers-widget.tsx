// Follows MoneyMatter's trackers widget (AGPL-3.0, see NOTICE.md).
import { Meter } from '~/components/dashboard/meter';
import { WidgetCard, WidgetLink } from '~/components/dashboard/widget-card';
import { WidgetEmpty, WidgetMore } from '~/components/dashboard/widget-empty';
import { useAmountsHidden } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { Badge } from '~/components/ui/badge';
import { useLocalToday } from '~/hooks/use-local-today';
import { trackerStatusText, trackerTimeStatus, widgetTrackers } from '~/lib/tracker-status';
import { trackerStatusWord, trackerTone } from '~/lib/trackers';
import { cn } from '~/lib/utils';

import type { TrackerDto } from '@mt/shared';

/**
 * Trackers: how much of its limit each tracker has used, at most 5, in `widgetTrackers`' order. Two columns of
 * trackers from a 36rem panel. Each is its name, then "Ended" and "Over limit" or "No rate for {code}", then the bar
 * and "{spent} of {limit}", or the spent figure alone without a limit. The trackers are now's, whatever the month.
 */
export function TrackersWidget({
  trackers,
  loadedOn,
}: {
  /** `null` when the trackers could not be loaded. */
  trackers: TrackerDto[] | null;
  /** The server's date at load, which places the trackers until the reader's own date is known. */
  loadedOn: string;
}) {
  const hidden = useAmountsHidden();
  const today = useLocalToday() ?? loadedOn;
  const shown = trackers && widgetTrackers(trackers, today);
  const more = shown ? trackers.filter((tracker) => !tracker.archived).length - shown.length : 0;

  return (
    <WidgetCard id="trackers" title="Trackers" action={<WidgetLink to="/trackers" label="View all" />}>
      {!shown ? (
        <WidgetEmpty>Trackers could not be loaded.</WidgetEmpty>
      ) : shown.length === 0 ? (
        <WidgetEmpty link={{ to: '/trackers', label: 'Create a tracker' }}>No trackers to show.</WidgetEmpty>
      ) : (
        <div className="@container grid grid-cols-[minmax(0,1fr)] gap-4">
          <ul aria-label="Trackers" className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-5 @xl:grid-cols-2">
            {shown.map((tracker) => {
              // Spent is in the base currency; without one the API counts in the limit's currency.
              const currency = tracker.baseCurrencyCode ?? tracker.limit?.currencyCode ?? null;
              const status = hidden ? null : trackerStatusWord(tracker);
              const time = trackerTimeStatus(tracker, today);
              const ended = time.kind === 'ended' ? trackerStatusText(time) : null;
              return (
                <li key={tracker.id} className="@container grid min-w-0 content-start gap-1">
                  <p className="truncate font-medium" title={tracker.name}>
                    {tracker.name}
                  </p>
                  {/* On their own line, so they never cut the name short. */}
                  {(ended || status) && (
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {ended && (
                        <Badge variant="outline" className="shrink-0 font-normal">
                          {ended}
                        </Badge>
                      )}
                      {status && (
                        <span className={cn('text-caption', status.danger ? 'text-danger' : 'text-muted-foreground')}>
                          {status.text}
                        </span>
                      )}
                    </p>
                  )}
                  {tracker.limit && (
                    <Meter
                      label={`${tracker.name}: share of limit used`}
                      share={tracker.rateMissing ? null : tracker.usedPercent}
                      tone={trackerTone(tracker)}
                      valueText={`no exchange rate for ${tracker.limit.currencyCode}`}
                    />
                  )}
                  <p className="grid grid-cols-[minmax(0,1fr)] gap-x-2 text-sm @min-[22rem]:grid-cols-2">
                    <span className="@container block min-w-0">
                      {currency ? <Money amount={tracker.spent} currency={currency} fit="100cqi" /> : '—'}
                    </span>{' '}
                    {tracker.limit && (
                      <span className="flex min-w-0 items-baseline gap-1">
                        <span className="shrink-0 text-muted-foreground">of</span>{' '}
                        <span className="@container block min-w-0 flex-1">
                          <Money amount={tracker.limit.amount} currency={tracker.limit.currencyCode} fit="100cqi" />
                        </span>
                      </span>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
          {more > 0 && (
            <div>
              <WidgetMore count={more} page="Trackers" to="/trackers" />
            </div>
          )}
        </div>
      )}
    </WidgetCard>
  );
}
