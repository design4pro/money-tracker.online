import Big from 'big.js';

/**
 * The one locale for every number and date on screen. The interface is English and amounts are typed with a
 * decimal point, so figures are shown the same way. A fixed locale also makes the server and the browser print
 * identical text, so hydration never swaps a figure.
 */
export const DISPLAY_LOCALE = 'en-GB';

/** True minus (U+2212): the same width as "+", and it does not break a line. */
export const MINUS = '−';
const NBSP = ' ';

/** Removes a leading sign from a decimal string. Zero is neither negative nor positive. */
function splitSign(amount: string): { negative: boolean; zero: boolean; magnitude: string } {
  const trimmed = amount.trim();
  const magnitude = trimmed.replace(/^[+-]/, '');
  let zero = false;
  try {
    zero = new Big(magnitude).eq(0);
  } catch {
    // Not a decimal: printed as given, without a sign of its own.
    zero = true;
  }
  return { negative: trimmed.startsWith('-') && !zero, zero, magnitude };
}

/**
 * Formats a decimal string (the API never sends money as a JS number) for display: the ISO code before the
 * figure, thousands always grouped, a true minus. `Intl.NumberFormat` formats strings exactly, so no digit is
 * lost to floating point. `sign: 'always'` adds "+" to positive amounts, for changes such as a net result.
 */
export function formatMoney({
  amount,
  currency,
  sign = 'auto',
}: {
  amount: string;
  currency: string;
  sign?: 'auto' | 'always';
}): string {
  const { negative, zero, magnitude } = splitSign(amount);
  const positive = !negative && !zero && sign === 'always';
  const prefix = negative ? MINUS : positive ? '+' : '';
  let body: string;
  try {
    body = new Intl.NumberFormat(DISPLAY_LOCALE, {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      useGrouping: 'always',
    }).format(magnitude as unknown as number);
  } catch {
    // Custom or crypto codes are not ISO currencies for Intl: the same layout, with every decimal kept.
    let figure = magnitude;
    try {
      figure = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 20, useGrouping: 'always' }).format(
        magnitude as unknown as number,
      );
    } catch {
      // Not a number at all: shown as given.
    }
    body = `${currency}${NBSP}${figure}`;
  }
  return `${prefix}${body}`;
}

/** The opposite sign of a decimal string, without converting it to a number. */
export function negate(amount: string): string {
  const trimmed = amount.trim();
  return trimmed.startsWith('-') ? trimmed.slice(1) : `-${trimmed.replace(/^\+/, '')}`;
}

/** A whole-number percent such as `99.8` (not `0.998`), with at most one decimal: "99.8%". */
export function formatPercent(percent: number | string): string {
  // The string form `99.8E-2` keeps the value exact; Intl scales it back by 100.
  return new Intl.NumberFormat(DISPLAY_LOCALE, { style: 'percent', maximumFractionDigits: 1 }).format(
    `${percent}E-2` as unknown as number,
  );
}

/** A plain count with grouping, such as "1,204". */
export function formatCount(count: number): string {
  return new Intl.NumberFormat(DISPLAY_LOCALE, { useGrouping: 'always' }).format(count);
}

const dateFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * The display date: "2 Dec 2026". Takes a `YYYY-MM-DD` day or an ISO timestamp; only the day part counts, because
 * the ledger stores a chosen day at 12:00 UTC.
 */
export function formatDate(value: string): string {
  const day = value.slice(0, 10);
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date);
}

/** A moment in the reader's own time zone: "2 Dec 2026, 14:05". */
export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
