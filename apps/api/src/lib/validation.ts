import { zValidator } from '@hono/zod-validator';
import Big from 'big.js';
import type { ValidationTargets } from 'hono';
import { z } from 'zod';

import { normalizeMoney } from '@mt/db';

/** A decimal string within the DECIMAL(36,18) bounds. Amounts travel as strings, never as JS numbers. */
export const moneyString = z.string().refine(
  (value) => {
    try {
      normalizeMoney(value);
      return true;
    } catch {
      return false;
    }
  },
  { message: 'must be a decimal string with at most 18 integer and 18 fractional digits' },
);

/** A money string of zero or more, in canonical form, so a negative zero is "0". */
export const nonNegativeMoney = moneyString.transform(normalizeMoney).refine((value) => !value.startsWith('-'), {
  message: 'must not be negative',
});

/** A money string above zero, in canonical form. */
export const positiveAmount = moneyString
  .transform(normalizeMoney)
  .refine((value) => new Big(value).gt(0), { message: 'must be greater than zero' });

export const isoDateTime = z.iso.datetime().transform((value) => new Date(value));

/** Validator that answers 422 with the list of problems, like every other validation failure of the API. */
export function validate<T extends z.ZodType, Target extends keyof ValidationTargets>(target: Target, schema: T) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json({ error: 'validation_error', issues: result.error.issues }, 422);
    }
  });
}
