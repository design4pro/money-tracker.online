import Big from 'big.js';

/** Account types whose forms edit the credit limit. Another type keeps a limit it already has, read-only. */
const CREDIT_LIMIT_CATEGORIES: ReadonlySet<string> = new Set(['credit-card', 'overdraft']);

export function usesCreditLimit(category: string): boolean {
  return CREDIT_LIMIT_CATEGORIES.has(category);
}

export const CREDIT_LIMIT_HINT = '0 means no limit.';
export const CREDIT_LIMIT_READ_ONLY =
  'Credit limits apply to credit cards and overdrafts. Choose one of those types to change it.';
export const CREDIT_LIMIT_INVALID = 'Enter a credit limit of 0 or more, such as 1500.00.';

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
