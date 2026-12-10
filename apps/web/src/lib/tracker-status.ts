// Follows MoneyMatter's trackers (AGPL-3.0, see NOTICE.md).
import { formatDate } from '~/lib/format';

import type { TrackerDto } from '@mt/shared';

/** Where a tracker's dates stand on a day. Dates are `YYYY-MM-DD` days, both ends inclusive; open ends are unbounded. */
export type TrackerTimeStatus =
  | { kind: 'active'; daysLeft: number | null }
  | { kind: 'upcoming'; daysUntil: number }
  | { kind: 'ended' }
  | { kind: 'noDates' };

export type TrackerGroup = TrackerTimeStatus['kind'] | 'archived';

/** The page lists its groups in this order. */
export const TRACKER_GROUP_ORDER: TrackerGroup[] = ['active', 'upcoming', 'noDates', 'ended', 'archived'];

export const TRACKER_GROUP_LABELS: Record<TrackerGroup, string> = {
  active: 'Active',
  upcoming: 'Upcoming',
  noDates: 'No dates',
  ended: 'Ended',
  archived: 'Archived',
};

/** Whole days from `from` to `to`, both `YYYY-MM-DD`; calendar days, so a time zone's DST never shifts them. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The status of a tracker's dates on `today` (the reader's local `YYYY-MM-DD`). */
export function trackerTimeStatus(
  tracker: Pick<TrackerDto, 'startDate' | 'endDate'>,
  today: string,
): TrackerTimeStatus {
  const { startDate, endDate } = tracker;
  if (!startDate && !endDate) return { kind: 'noDates' };
  if (endDate && today > endDate) return { kind: 'ended' };
  if (startDate && today < startDate) return { kind: 'upcoming', daysUntil: daysBetween(today, startDate) };
  return { kind: 'active', daysLeft: endDate ? daysBetween(today, endDate) : null };
}

/** The status in words for the row's badge, or null when there is nothing to add (no end, no dates). */
export function trackerStatusText(status: TrackerTimeStatus): string | null {
  switch (status.kind) {
    case 'active':
      if (status.daysLeft === null) return null;
      if (status.daysLeft <= 0) return 'Last day';
      return status.daysLeft === 1 ? '1 day left' : `${status.daysLeft} days left`;
    case 'upcoming':
      return status.daysUntil === 1 ? 'Starts tomorrow' : `Starts in ${status.daysUntil} days`;
    case 'ended':
      return 'Ended';
    case 'noDates':
      return null;
  }
}

export function trackerGroup(tracker: Pick<TrackerDto, 'archived' | 'startDate' | 'endDate'>, today: string) {
  return tracker.archived ? 'archived' : trackerTimeStatus(tracker, today).kind;
}

/**
 * The trackers by group, in `TRACKER_GROUP_ORDER`, leaving out empty groups. Within a group they keep the order they
 * came in (the API's: oldest first).
 */
export function groupTrackers<T extends Pick<TrackerDto, 'archived' | 'startDate' | 'endDate'>>(
  trackers: readonly T[],
  today: string,
): { group: TrackerGroup; trackers: T[] }[] {
  return TRACKER_GROUP_ORDER.map((group) => ({
    group,
    trackers: trackers.filter((tracker) => trackerGroup(tracker, today) === group),
  })).filter((entry) => entry.trackers.length > 0);
}

/** "1 Dec 2026 – 31 Dec 2026", "From 1 Dec 2026", "Until 31 Dec 2026", or null without dates. */
export function trackerDatesText(tracker: Pick<TrackerDto, 'startDate' | 'endDate'>): string | null {
  const { startDate, endDate } = tracker;
  if (startDate && endDate) {
    return startDate === endDate ? formatDate(startDate) : `${formatDate(startDate)} – ${formatDate(endDate)}`;
  }
  if (startDate) return `From ${formatDate(startDate)}`;
  if (endDate) return `Until ${formatDate(endDate)}`;
  return null;
}

export type TrackerKindFilter = 'all' | 'auto' | 'picked';

export function filterTrackers<T extends Pick<TrackerDto, 'autoAdd'>>(trackers: readonly T[], kind: TrackerKindFilter) {
  if (kind === 'all') return [...trackers];
  return trackers.filter((tracker) => tracker.autoAdd === (kind === 'auto'));
}

/** 0 with a Used share, 1 with a limit but no share (such as with no exchange rate), 2 without a limit. */
const shareRank = ({ limit, usedPercent }: Pick<TrackerDto, 'limit' | 'usedPercent'>) =>
  !limit ? 2 : usedPercent === null ? 1 : 0;

/**
 * The dashboard widget's trackers: those not archived, the ones that have not ended on `today` first, then by Used
 * share, highest first, those without a limit last, then by name; at most `max`.
 */
export function widgetTrackers<
  T extends Pick<TrackerDto, 'name' | 'archived' | 'startDate' | 'endDate' | 'limit' | 'usedPercent'>,
>(trackers: readonly T[], today: string, max = 5): T[] {
  const ended = (tracker: T) => Number(trackerTimeStatus(tracker, today).kind === 'ended');
  return trackers
    .filter((tracker) => !tracker.archived)
    .sort(
      (a, b) =>
        ended(a) - ended(b) ||
        shareRank(a) - shareRank(b) ||
        (b.usedPercent ?? 0) - (a.usedPercent ?? 0) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, max);
}
