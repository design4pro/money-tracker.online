import type { HonoRequest } from 'hono';
import { z } from 'zod';

import { positiveAmount } from './validation';

const recordBody = z.object({ amount: positiveAmount.optional() });

/**
 * The parsed body of a record request, which may be left out: no body, or an empty one, enters no amount.
 * `validate('json', ...)` would refuse an empty one.
 */
export async function parseRecordBody(req: HonoRequest) {
  const text = (await req.text()).trim() || '{}';
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // The schema refuses the text itself, which is not an object.
    body = text;
  }
  return recordBody.safeParse(body);
}
