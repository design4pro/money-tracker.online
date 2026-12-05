import Big from 'big.js';

/** Account types whose forms edit the credit limit. Another type keeps a limit it already has, read-only. */
const CREDIT_LIMIT_CATEGORIES: ReadonlySet<string> = new Set(['credit-card', 'overdraft']);

export function usesCreditLimit(category: string): boolean {
  return CREDIT_LIMIT_CATEGORIES.has(category);
}

/** The field's label, with the account's currency. */
export function creditLimitLabel(currencyCode: string): string {
  return `Credit limit (${currencyCode})`;
}

/**
 * The hint under the editable field, the note under a read-only limit and the error that takes the hint's place each
 * fit one line on a 320px phone (288px at 14px), so the field keeps its height in every state.
 */
export const CREDIT_LIMIT_HINT = '0 means no limit.';
export const CREDIT_LIMIT_READ_ONLY = 'Change it on a Credit card or Overdraft.';
export const CREDIT_LIMIT_INVALID = 'Enter 0 or more, such as 1500.00.';

/** A typed credit limit as a plain decimal string, an empty field being 0; null when it is not a number of 0 or more. */
export function parseCreditLimit(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return '0';
  try {
    const value = new Big(trimmed);
    if (value.lt(0)) return null;
    return value.eq(0) ? '0' : value.toFixed();
  } catch {
    return null;
  }
}

/**
 * The API's 422 for an amount it cannot price in the base currency ("no exchange rate EUR/PLN on or before
 * 2026-12-04; send refAmount") in plain words, naming both currencies and what could not be saved: the opening
 * balance when the API asks for `refAmount`, otherwise the credit limit. Undefined for any other message.
 */
export function missingRateMessage(message: string): string | undefined {
  // oxlint-disable-next-line mt/no-error-text-parsing -- parses the API 422 text until the API sends a code for a missing rate
  const match = /^no exchange rate (\S+)\/(\S+) on or before \d{4}-\d{2}-\d{2}(?:; send (\w+))?$/.exec(message);
  if (!match) return undefined;
  const [, from, to, hint] = match;
  const what = hint === 'refAmount' ? 'the opening balance' : 'the credit limit';
  return `There is no ${from} to ${to} exchange rate yet, so ${what} cannot be saved. Try again tomorrow.`;
}
