import { and, between, eq, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { isValidDay, occurrencesBefore, type OccurrenceDto, type OccurrencePageDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { validate } from '../lib/validation';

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
    const newest = days.at(0);
    const oldest = days.at(-1);
    const t = schema.transactions;
    const payments =
      newest && oldest
        ? await db
            .select({
              day: t.occurrenceDate,
              transactionId: t.id,
              accountId: t.accountId,
              currencyCode: t.currencyCode,
              amount: t.amount,
              time: t.time,
            })
            .from(t)
            .where(
              and(
                eq(t.recurringId, rule.id),
                between(t.occurrenceDate, oldest, newest),
                eq(t.userId, userId),
                isNull(t.deletedAt),
              ),
            )
        : [];
    const paidBy = new Map(payments.map(({ day, ...payment }) => [day, payment]));

    const items = days.map((day): OccurrenceDto => {
      const payment = paidBy.get(day);
      return {
        day,
        status: payment ? 'paid' : day === rule.nextDate ? 'next' : 'not_paid',
        payment: payment ? { ...payment, time: payment.time.toISOString() } : null,
      };
    });
    const nextBefore = oldest && oldest > rule.startDate ? oldest : null;
    return c.json({ items, nextBefore } satisfies OccurrencePageDto);
  });
