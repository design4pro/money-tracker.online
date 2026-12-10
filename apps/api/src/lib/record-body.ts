import type { HonoRequest } from 'hono';
import { z } from 'zod';

import { ValidationError } from '@mt/ledger';

import { positiveAmount } from './validation';

const recordBody = z.object({ amount: positiveAmount.optional() });

/**
 * The amount entered for a record request, if any. Its body is optional, which `validate('json', ...)` does not allow:
 * no body, or an empty one, enters nothing.
 */
export async function enteredAmount(req: HonoRequest): Promise<string | undefined> {
  const text = await req.text();
  if (!text.trim()) return undefined;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ValidationError('the body must be JSON');
  }
  const result = recordBody.safeParse(body);
  if (!result.success) throw new ValidationError('amount must be a decimal string greater than zero');
  return result.data.amount;
}
