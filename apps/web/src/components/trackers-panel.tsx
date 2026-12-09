import { useNavigate } from '@tanstack/react-router';
import { Archive, ArchiveRestore, List, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Meter } from '~/components/dashboard/meter';
import { FormError } from '~/components/form-error';
import { useAmountsHidden } from '~/components/hide-amounts';
import { AMOUNT_BOX, AMOUNT_COLUMN, Money } from '~/components/money';
import { PageDataError } from '~/components/route-status';
import { ConfirmDialog, RowActions } from '~/components/row-actions';
import { TrackerDialog } from '~/components/tracker-dialog';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { useLocalToday } from '~/hooks/use-local-today';
import { apiSend } from '~/lib/api-client';
import {
  filterTrackers,
  groupTrackers,
  TRACKER_GROUP_LABELS,
  trackerDatesText,
  trackerStatusText,
  trackerTimeStatus,
  type TrackerKindFilter,
} from '~/lib/tracker-status';
import { trackerRefusalMessage, trackerStatusWord, trackerTone, transactionCount } from '~/lib/trackers';
import { cn } from '~/lib/utils';

import type { CategoryDto, TrackerDto } from '@mt/shared';

/**
 * List pattern (DESIGN.md, Tables): below a 52rem container, where the three amount columns and the actions (38.5rem)
 * would leave the name less than 13.5rem, each tracker becomes a statement: the name, its badges and caption, and its
 * bar, with the "…" menu beside the name, then Spent, Limit and Left, each on a line of its own with its label on the
 * left and its amount in a 10rem box on the right. Literal class names, so Tailwind finds them.
 */
const LIST = {
  row: '@max-[52rem]:grid @max-[52rem]:grid-cols-[minmax(0,1fr)_auto] @max-[52rem]:gap-x-3 @max-[52rem]:gap-y-1 @max-[52rem]:px-3 @max-[52rem]:py-3',
  name: '@max-[52rem]:col-start-1 @max-[52rem]:row-start-1 @max-[52rem]:p-0',
  actions: '@max-[52rem]:col-start-2 @max-[52rem]:row-start-1 @max-[52rem]:p-0',
  figure:
    '@max-[52rem]:col-span-2 @max-[52rem]:flex @max-[52rem]:items-baseline @max-[52rem]:justify-between @max-[52rem]:gap-3 @max-[52rem]:p-0',
  label: 'hidden min-w-0 flex-1 truncate text-left @max-[52rem]:inline',
  box: 'block @max-[52rem]:w-40 @max-[52rem]:shrink-0',
};

const KIND_LABELS: Record<TrackerKindFilter, string> = { all: 'All', auto: 'Auto-add', picked: 'Hand-picked' };
const KIND_EMPTY: Record<Exclude<TrackerKindFilter, 'all'>, string> = {
  auto: 'No auto-add trackers.',
  picked: 'No hand-picked trackers.',
};

interface PanelProps {
  /** `null` when the trackers could not be loaded. */
  trackers: TrackerDto[] | null;
  categories: CategoryDto[];
  /** The currencies a limit can be in. */
  currencies: string[];
  baseCurrencyCode: string | null;
  /** The server's date at load, which places the trackers until the reader's own date is known. */
  loadedOn: string;
  onChanged: () => void | Promise<void>;
}

/** The `/trackers` page below its heading: the toolbar, then the trackers by group (Active, Upcoming, …). */
export function TrackersPanel({ trackers, categories, currencies, baseCurrencyCode, loadedOn, onChanged }: PanelProps) {
  const id = useId();
  const navigate = useNavigate();
  const today = useLocalToday() ?? loadedOn;
  const [kind, setKind] = useState<TrackerKindFilter>('all');
  const [editing, setEditing] = useState<TrackerDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<TrackerDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (trackers === null) return <PageDataError what="Trackers" />;

  async function run(call: () => Promise<unknown>, after?: () => void) {
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      await call();
      after?.();
      await onChanged();
    } catch (e) {
      setError(trackerRefusalMessage(e));
    } finally {
      setPending(false);
    }
  }

  const archive = (tracker: TrackerDto) =>
    void run(
      () => apiSend('PATCH', `/api/trackers/${tracker.id}`, { archived: !tracker.archived }),
      () => setNotice(tracker.archived ? `Tracker ${tracker.name} unarchived.` : `Tracker ${tracker.name} archived.`),
    );

  const counts: Record<TrackerKindFilter, number> = {
    all: trackers.length,
    auto: trackers.filter((t) => t.autoAdd).length,
    picked: trackers.filter((t) => !t.autoAdd).length,
  };
  const groups = groupTrackers(filterTrackers(trackers, kind), today);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => (setError(null), setEditing('new'))}>
          <Plus aria-hidden="true" />
          New tracker
        </Button>
        {trackers.length > 0 && (
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="Show trackers"
            value={kind}
            onValueChange={(value) => value && setKind(value as TrackerKindFilter)}
          >
            {(Object.keys(KIND_LABELS) as TrackerKindFilter[]).map((key) => (
              <ToggleGroupItem key={key} value={key} className="gap-1.5 px-3">
                {KIND_LABELS[key]}
                <span className="text-muted-foreground tabular-nums">{counts[key]}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        {notice && (
          <p role="status" className="text-sm text-muted-foreground">
            {notice}
          </p>
        )}
      </div>
      {editing === null && deleting === null && <FormError message={error} />}

      {trackers.length === 0 ? (
        <p className="text-muted-foreground">No trackers yet. Create one to watch spending over a date range.</p>
      ) : groups.length === 0 ? (
        <p className="text-muted-foreground">{KIND_EMPTY[kind as Exclude<TrackerKindFilter, 'all'>]}</p>
      ) : (
        <div className="grid gap-8">
          {groups.map(({ group, trackers: rows }) => (
            <section key={group} aria-labelledby={`${id}-${group}`} className="grid gap-3">
              <h2 id={`${id}-${group}`} className="text-lg font-semibold">
                {TRACKER_GROUP_LABELS[group]}
              </h2>
              <TrackerRows
                label={`${TRACKER_GROUP_LABELS[group]} trackers`}
                trackers={rows}
                today={today}
                baseCurrencyCode={baseCurrencyCode}
                onEdit={(tracker) => (setError(null), setEditing(tracker))}
                onView={(tracker) => void navigate({ to: '/transactions', search: { trackerId: tracker.id } })}
                onArchive={archive}
                onDelete={(tracker) => (setError(null), setDeleting(tracker))}
              />
            </section>
          ))}
        </div>
      )}

      <TrackerDialog
        open={editing !== null}
        tracker={editing === 'new' ? null : editing}
        categories={categories}
        currencies={currencies}
        baseCurrencyCode={baseCurrencyCode}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await onChanged();
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete tracker ${deleting?.name ?? ''}?`}
        confirmLabel="Delete tracker"
        pending={pending}
        error={deleting ? error : null}
        onCancel={() => (setDeleting(null), setError(null))}
        onConfirm={() => {
          if (!deleting) return;
          void run(
            () => apiSend('DELETE', `/api/trackers/${deleting.id}`),
            () => setDeleting(null),
          );
        }}
      >
        <p>Its transactions stay.</p>
      </ConfirmDialog>
    </>
  );
}

interface RowsProps {
  label: string;
  trackers: TrackerDto[];
  /** The reader's `YYYY-MM-DD`, for the time status. */
  today: string;
  baseCurrencyCode: string | null;
  onEdit: (tracker: TrackerDto) => void;
  onView: (tracker: TrackerDto) => void;
  onArchive: (tracker: TrackerDto) => void;
  onDelete: (tracker: TrackerDto) => void;
}

/**
 * Trackers as a table from a 52rem container (the name with its badges, caption and bar, then Spent, Limit and Left)
 * and a statement list below it. Over the limit the bar is full in the expense colour, its box prints the share
 * ("114%"), "Over limit" stands by Left and Left carries its minus, so colour never says it alone. While amounts are
 * hidden the bar and its box are empty and the word goes; every box keeps its size, so nothing moves.
 */
export function TrackerRows({
  label,
  trackers,
  today,
  baseCurrencyCode,
  onEdit,
  onView,
  onArchive,
  onDelete,
}: RowsProps) {
  const hidden = useAmountsHidden();
  return (
    <div className="@container min-w-0">
      <Table aria-label={label} className="table-fixed @max-[52rem]:block">
        <TableHeader className="@max-[52rem]:sr-only">
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col">Tracker</TableHead>
            {['Spent', 'Limit', 'Left'].map((column) => (
              <TableHead key={column} scope="col" className={cn(AMOUNT_COLUMN, 'text-right')}>
                {column}
              </TableHead>
            ))}
            <TableHead scope="col" className="w-22">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="@max-[52rem]:block">
          {trackers.map((tracker) => {
            // Spent is in the base currency; without one the API counts in the limit's currency.
            const currency = baseCurrencyCode ?? tracker.limit?.currencyCode ?? null;
            const status = hidden ? null : trackerStatusWord(tracker);
            const time = trackerStatusText(trackerTimeStatus(tracker, today));
            const caption = [trackerDatesText(tracker), transactionCount(tracker.count)].filter(Boolean).join(' · ');
            const name = `tracker ${tracker.name}`;
            return (
              <TableRow key={tracker.id} className={LIST.row}>
                <TableHead scope="row" className={cn('h-auto py-2.5 align-top font-normal', LIST.name)}>
                  <span className="block truncate font-medium" title={tracker.name}>
                    {tracker.name}
                  </span>
                  <span data-slot="tracker-details" className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    {tracker.autoAdd && (
                      <Badge variant="secondary" className="shrink-0 font-normal">
                        Auto-add
                      </Badge>
                    )}
                    {time && (
                      <Badge variant="outline" className="shrink-0 font-normal">
                        {time}
                      </Badge>
                    )}
                    <span
                      className="min-w-24 flex-[1_1_0%] truncate text-caption text-muted-foreground"
                      title={caption}
                    >
                      {caption}
                    </span>
                  </span>
                  {tracker.limit && (
                    <span className="mt-2 block">
                      <Meter
                        label={`${tracker.name}: share of limit used`}
                        share={tracker.rateMissing ? null : tracker.usedPercent}
                        tone={trackerTone(tracker)}
                        valueText={`no exchange rate for ${tracker.limit.currencyCode}`}
                      />
                    </span>
                  )}
                </TableHead>
                <TableCell
                  className={cn(
                    'text-right align-top @max-[52rem]:text-caption @max-[52rem]:text-muted-foreground',
                    LIST.figure,
                    '@max-[52rem]:row-start-2',
                  )}
                >
                  <span className={LIST.label}>Spent</span>
                  <span className={LIST.box}>
                    {currency ? (
                      // A refund larger than the spending makes Spent negative: signed, but not a warning.
                      <Money amount={tracker.spent} currency={currency} fit={AMOUNT_BOX} className="text-inherit" />
                    ) : (
                      '—'
                    )}
                  </span>
                </TableCell>
                <TableCell
                  className={cn(
                    'text-right align-top @max-[52rem]:text-caption @max-[52rem]:text-muted-foreground',
                    LIST.figure,
                    '@max-[52rem]:row-start-3',
                  )}
                >
                  <span className={LIST.label}>Limit</span>
                  <span className={cn(LIST.box, !tracker.limit && 'text-muted-foreground')}>
                    {tracker.limit ? (
                      <Money amount={tracker.limit.amount} currency={tracker.limit.currencyCode} fit={AMOUNT_BOX} />
                    ) : (
                      'No limit'
                    )}
                  </span>
                </TableCell>
                <TableCell
                  className={cn(
                    'text-right align-top',
                    LIST.figure,
                    '@max-[52rem]:row-start-4',
                    !tracker.limit && '@max-[52rem]:hidden',
                  )}
                >
                  <span className={cn(LIST.label, '@max-[52rem]:flex @max-[52rem]:gap-2')}>
                    Left
                    {status && (
                      <span className={cn('text-caption', status.danger ? 'text-danger' : 'text-muted-foreground')}>
                        {status.text}
                      </span>
                    )}
                  </span>
                  <span className={LIST.box}>
                    {tracker.limit && tracker.left !== null && currency ? (
                      <Money amount={tracker.left} currency={currency} fit={AMOUNT_BOX} />
                    ) : tracker.limit ? (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">unknown</span>
                      </>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      'block h-5 text-caption @max-[52rem]:hidden',
                      status?.danger ? 'text-danger' : 'text-muted-foreground',
                    )}
                  >
                    {status?.text}
                  </span>
                </TableCell>
                <TableCell className={cn('py-1.5 align-top', LIST.actions)}>
                  <RowActions
                    name={name}
                    primary={{ label: 'Edit', icon: Pencil, onSelect: () => onEdit(tracker) }}
                    items={[
                      { label: 'View transactions', icon: List, onSelect: () => onView(tracker) },
                      tracker.archived
                        ? { label: 'Unarchive', icon: ArchiveRestore, onSelect: () => onArchive(tracker) }
                        : { label: 'Archive', icon: Archive, onSelect: () => onArchive(tracker) },
                      { label: 'Delete', icon: Trash2, destructive: true, onSelect: () => onDelete(tracker) },
                    ]}
                    collapse
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
