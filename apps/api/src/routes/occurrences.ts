import { and, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { isValidDay, occurrencesBefore, type OccurrenceActionDto, type OccurrencePageDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { toOccurrenceDtos } from '../lib/occurrences';
import { parseRecordBody } from '../lib/record-body';
import { toRecurringDtos } from '../lib/recurring-dto';
import { validate } from '../lib/validation';

type Rule = typeof schema.recurringPayments.$inferSelect;

const matchBody = z.object({ transactionId: z.string().min(1) });

/** What an action on one occurrence answers: that occurrence and the rule, whose cursor the action may have moved. */
async function actionAnswer(c: Context<AppEnv>, rule: Rule, day: string): Promise<OccurrenceActionDto> {
  const db = getDb(c.env.DB);
  const userId = c.get('userId');
  const [[occurrence], [recurringPayment]] = await Promise.all([
    toOccurrenceDtos(db, userId, c.get('isDemo'), rule, [day]),
    toRecurringDtos(db, userId, c.get('isDemo'), [rule]),
  ]);
  return { occurrence: occurrence!, recurringPayment: recurringPayment! };
}

const listQuery = z.object({
  before: z.string().refine(isValidDay, 'must be a real date as YYYY-MM-DD').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});

export const occurrencesRoute = new Hono<AppEnv>()
  /** A rule's occurrences, newest first, from the next one back to the start date, each with its payment. */
  .get('/recurring/:id/occurrences', validate('query', listQuery), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const r = schema.recurringPayments;
    const [rule] = await db
      .select()
      .from(r)
      .where(and(eq(r.id, c.req.param('id')), eq(r.userId, userId)));
    if (!rule) return c.json({ error: 'NotFoundError' }, 404);

    const days = occurrencesBefore(rule, { ...c.req.valid('query'), today: new Date().toISOString().slice(0, 10) });
    const items = await toOccurrenceDtos(db, userId, c.get('isDemo'), rule, days);
    const oldest = days.at(-1);
    const nextBefore = oldest && oldest > rule.startDate ? oldest : null;
    return c.json({ items, nextBefore } satisfies OccurrencePageDto);
  })
  .post('/recurring/:id/occurrences/:day/record', async (c) => {
    const { id, day } = c.req.param();
    const body = await parseRecordBody(c.req);
    if (!body.success) return c.json({ error: 'validation_error', issues: body.error.issues }, 422);
    const rule = await c.env.LEDGER.getByName(c.get('userId')).recordOccurrence(id, day, body.data.amount);
    return c.json(await actionAnswer(c, rule, day));
  })
  .post('/recurring/:id/occurrences/:day/match', validate('json', matchBody), async (c) => {
    const { id, day } = c.req.param();
    const { transactionId } = c.req.valid('json');
    const rule = await c.env.LEDGER.getByName(c.get('userId')).matchOccurrence(id, day, transactionId);
    return c.json(await actionAnswer(c, rule, day));
  })
  .post('/recurring/:id/occurrences/:day/unmatch', async (c) => {
    const { id, day } = c.req.param();
    const rule = await c.env.LEDGER.getByName(c.get('userId')).unmatchOccurrence(id, day);
    return c.json(await actionAnswer(c, rule, day));
  });
