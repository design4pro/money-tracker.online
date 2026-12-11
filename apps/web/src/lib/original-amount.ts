import Big from 'big.js';

/**
 * What "Fill from rate" puts in the original amount: the transaction's `amount` at `rate` (1 unit of the account's
 * currency in the original currency), rounded half-up to the original currency's `decimals`. Null while the amount is
 * not a decimal above 0.
 */
export function originalFromRate(amount: string, rate: string, decimals: number): string | null {
  let value: Big;
  try {
    value = new Big(amount.trim());
  } catch {
    return null;
  }
  return value.gt(0) ? value.times(rate).toFixed(decimals, Big.roundHalfUp) : null;
}

/**
 * The original amount fields as the API takes them: both values, or null for both when both are empty. Null when only
 * one is filled in, which cannot be saved.
 */
export function originalPair(currency: string, amount: string) {
  const typed = amount.trim();
  if (Boolean(currency) !== Boolean(typed)) return null;
  return { originalCurrencyCode: currency || null, originalAmount: typed || null };
}
