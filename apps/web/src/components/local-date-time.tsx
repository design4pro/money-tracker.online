import { useHydrated } from '~/hooks/use-hydrated';
import { formatDateTime, formatLocalDate } from '~/lib/format';

const HOUR = 3_600_000;

/** UTC offsets run from -12:00 to +14:00, so the reader's calendar day is the day at one of these shifts. */
const SHIFTS = [-12 * HOUR, 0, 14 * HOUR];

/**
 * A moment in the reader's own time zone, or `null` on the server and while React hydrates. The server runs in UTC
 * and cannot know the reader's zone, so the moment appears only after hydration; until then the caller leaves it out.
 */
export function useLocalDateTime(value: string): string | null {
  return useHydrated() ? formatDateTime(value) : null;
}

/**
 * Shows a moment ("2 Dec 2026, 14:05") in the reader's own time zone without a hydration mismatch or a layout shift.
 *
 * The server and the hydrating render show only invisible sizers: the moment in UTC, 12 hours earlier and 14 hours
 * later. Every time zone falls in that range, so one of them has the reader's day and month, and with tabular digits
 * the widest sizer is at least as wide as the local text. The local text appears after hydration in the same grid
 * cell, over the sizers, so the box keeps its width.
 */
export function LocalDateTime({ value }: { value: string }) {
  return <LocalMoment value={value} format={formatDateTime} />;
}

/** Like `LocalDateTime`, with the day only ("2 Dec 2026"). */
export function LocalDate({ value }: { value: string }) {
  return <LocalMoment value={value} format={formatLocalDate} />;
}

function LocalMoment({ value, format }: { value: string; format: (value: string, timeZone?: string) => string }) {
  const hydrated = useHydrated();
  const time = new Date(value).getTime();
  return (
    <time dateTime={value} className="inline-grid tabular-nums">
      {SHIFTS.map((shift) => (
        <span key={shift} aria-hidden="true" className="invisible col-start-1 row-start-1">
          {Number.isNaN(time) ? value : format(new Date(time + shift).toISOString(), 'UTC')}
        </span>
      ))}
      {hydrated && <span className="col-start-1 row-start-1">{format(value)}</span>}
    </time>
  );
}
