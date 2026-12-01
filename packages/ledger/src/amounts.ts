import Big from 'big.js';

import { normalizeMoney } from '@mt/db';

import { ValidationError } from './errors';

export type TransactionType = 'income' | 'expense';

/** Validates an unsigned money input: a canonical decimal strictly greater than zero. */
export function positiveAmount(value: string, field: string): string {
  let normalized: string;
  try {
    normalized = normalizeMoney(value);
  } catch {
    throw new ValidationError(`${field} is not a valid money value`);
  }
  if (new Big(normalized).lte(0)) throw new ValidationError(`${field} must be greater than zero`);
  return normalized;
}

/** Amounts are stored unsigned; the balance moves by +amount for income and -amount for expense. */
export function signedAmount(type: TransactionType, amount: string): Big {
  const value = new Big(amount);
  return type === 'income' ? value : value.times(-1);
}

/** UTC calendar day (YYYY-MM-DD) a balance row belongs to. */
export function utcDay(time: Date): string {
  return time.toISOString().slice(0, 10);
}
