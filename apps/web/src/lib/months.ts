import { DISPLAY_LOCALE } from '~/lib/format';

/** The month `offset` months away from `month` (`YYYY-MM`), across year boundaries. */
export function shiftMonth(month: string, offset: number): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (mon - 1) + offset;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Display name such as "January 2026", in UTC so it matches the API's month boundaries. */
export function monthLabel(month: string, locale = DISPLAY_LOCALE): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, mon - 1, 1)),
  );
}

/** A short month and year such as "Apr 2040", in UTC. */
export function monthLabelShort(month: string, locale = DISPLAY_LOCALE): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, mon - 1, 1)),
  );
}
