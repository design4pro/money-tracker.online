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

/**
 * Formats a decimal string (the API never sends money as a JS number) for display: the ISO code before the
 * figure, thousands always grouped, a true minus. The amount is rounded with big.js to the currency's decimals
 * before the sign is chosen, so −0.004 USD shows as "USD 0.00" and never as a negative zero. `Intl.NumberFormat`
 * formats the rounded string exactly, so no digit is lost to floating point. `sign: 'always'` adds "+" to positive
 * amounts, for changes such as a net result. Input that is not a decimal shows as "—".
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
  let value: Big;
  try {
    // big.js reads a leading minus but not a plus.
    value = new Big(amount.trim().replace(/^\+/, ''));
  } catch {
    return NO_AMOUNT;
  }
  const decimals = currencyDecimals(currency);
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
    const value = new Big(amount.trim());
    const places = amount.trim().split('.')[1]?.length ?? 0;
    return value.toFixed(Math.max(decimals, places));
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
