import Big from 'big.js';
import { customType } from 'drizzle-orm/sqlite-core';

/** Same bounds as upstream DECIMAL(36,18): 18 integer digits and 18 fractional digits. */
export const MONEY_INTEGER_DIGITS = 18;
export const MONEY_FRACTION_DIGITS = 18;

const MONEY_PATTERN = new RegExp(`^-?\\d{1,${MONEY_INTEGER_DIGITS}}(\\.\\d{1,${MONEY_FRACTION_DIGITS}})?$`);

/**
 * Normalizes a decimal string to its canonical form ("1.50" -> "1.5", "-0" -> "0").
 * Money is stored as TEXT because SQLite INTEGER is 64-bit and REAL is a float; both lose precision.
 * Throws on anything that is not a plain decimal within the DECIMAL(36,18) bounds.
 */
export function normalizeMoney(value: string): string {
  if (!MONEY_PATTERN.test(value)) {
    throw new RangeError(`Invalid money value: ${JSON.stringify(value)}`);
  }
  return new Big(value).toFixed();
}

/** Drizzle column type for money: a canonical decimal string in both directions. */
export const money = customType<{ data: string; driverData: string }>({
  dataType: () => 'text',
  toDriver: (value) => normalizeMoney(value),
  fromDriver: (value) => value,
});
