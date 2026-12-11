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

/** Shown in place of an amount that is not a decimal number. */
export const NO_AMOUNT = '—';

/** Decimal places Intl shows for an ISO currency (2 for USD, 3 for KWD, 0 for JPY); null for other codes. */
function currencyDecimals(currency: string): number | null {
  try {
    const options = new Intl.NumberFormat(DISPLAY_LOCALE, { style: 'currency', currency }).resolvedOptions();
    return options.maximumFractionDigits ?? null;
  } catch {
    return null;
  }
}

/** The decimals written in a decimal string: 3 for "1400.125", 0 for "430". */
function writtenDecimals(amount: string): number {
  return amount.trim().split('.')[1]?.length ?? 0;
}

/** Groups the whole part of a plain unsigned decimal ("1400.125") in thousands ("1,400.125"), digit for digit. */
function groupThousands(plain: string): string {
  const [whole = '', fraction] = plain.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/**
 * Formats a decimal string (the API never sends money as a JS number) for display: the ISO code before the
 * figure, thousands always grouped, a true minus. The amount is rounded with big.js to the currency's decimals
 * before the sign is chosen, so −0.004 USD shows as "USD 0.00" and never as a negative zero. `Intl.NumberFormat`
 * formats the rounded string exactly, so no digit is lost to floating point. `sign: 'always'` adds "+" to positive
 * amounts, for changes such as a net result. Input that is not a decimal shows as "—".
 *
 * `exact` keeps every decimal written in the amount instead of rounding, padded to the currency's decimals: the
 * digits of `amountForInput`, grouped ("PLN 1,400.125" where the field holds "1400.125"). It is for a figure that
 * stands in for a field's value. The grouping is done on the string, so no digit passes through a float.
 */
export function formatMoney({
  amount,
  currency,
  sign = 'auto',
  exact = false,
}: {
  amount: string;
  currency: string;
  sign?: 'auto' | 'always';
  exact?: boolean;
}): string {
  let value: Big;
  try {
    // big.js reads a leading minus but not a plus.
    value = new Big(amount.trim().replace(/^\+/, ''));
  } catch {
    return NO_AMOUNT;
  }
  const decimals = currencyDecimals(currency);
  if (exact) {
    const negative = value.lt(0);
    const positive = value.gt(0) && sign === 'always';
    const prefix = negative ? MINUS : positive ? '+' : '';
    const figure = groupThousands(value.abs().toFixed(Math.max(decimals ?? 0, writtenDecimals(amount))));
    return `${prefix}${currency}${NBSP}${figure}`;
  }
  const shown = decimals === null ? value : value.round(decimals, Big.roundHalfUp);
  const negative = shown.lt(0);
  const positive = shown.gt(0) && sign === 'always';
  const prefix = negative ? MINUS : positive ? '+' : '';
  // Plain notation: big.js would print very small numbers as "1e-8".
  const magnitude = decimals === null ? shown.abs().toFixed() : shown.abs().toFixed(decimals);
  let body: string;
  if (decimals !== null) {
    body = new Intl.NumberFormat(DISPLAY_LOCALE, {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      useGrouping: 'always',
    }).format(magnitude as unknown as number);
  } else {
    // Custom or crypto codes are not ISO currencies for Intl: the same layout, with every decimal kept.
    const figure = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 20, useGrouping: 'always' }).format(
      magnitude as unknown as number,
    );
    body = `${currency}${NBSP}${figure}`;
  }
  return `${prefix}${body}`;
}

/**
 * A stored amount as an input field shows it: a plain decimal padded to the currency's decimals ("430" in PLN
 * becomes "430.00"), with no code and no grouping, so it can be sent back as typed. Extra decimals are kept, never
 * rounded away; custom codes and text that is not a decimal come back unchanged.
 */
export function amountForInput(amount: string, currency: string): string {
  const decimals = currencyDecimals(currency);
  if (decimals === null) return amount;
  try {
    return new Big(amount.trim()).toFixed(Math.max(decimals, writtenDecimals(amount)));
  } catch {
    return amount;
  }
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

/** A change in percent, always signed unless it is zero: "+94.7%", "−12%" (true minus), "0%". */
export function formatChangePercent(percent: number): string {
  if (percent === 0) return formatPercent(0);
  return `${percent > 0 ? '+' : MINUS}${formatPercent(Math.abs(percent))}`;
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

const dayMonthFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A `YYYY-MM-DD` day as "19 Dec", for places where the year is plain from the context, such as chart ticks. */
export function formatDayMonth(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : dayMonthFormat.format(date);
}

/**
 * A moment as "2 Dec 2026, 14:05", in the given time zone or the runtime's own. The server runs in UTC and the browser
 * in the reader's zone, so server-rendered markup shows a moment through `<LocalDateTime>`, which calls this without a
 * time zone only in the browser.
 */
export function formatDateTime(value: string, timeZone?: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(date);
}

/**
 * The day a moment falls on, as "2 Dec 2026", in the given time zone or the runtime's own. `formatDate` is for a day
 * the user chose; server-rendered markup shows this one through `<LocalDate>`.
 */
export function formatLocalDate(value: string, timeZone?: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(
    date,
  );
}
