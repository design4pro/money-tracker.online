import Big from 'big.js';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { isValidDay, RECURRENCE_UNITS, type RecurringPaymentDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { assertOwnCategory } from '../lib/ownership';
import { advance } from '../lib/recurring';
import { refConverter } from '../lib/ref-amount';
import { moneyString, validate } from '../lib/validation';

/** Longest step a rule may take, so a typo cannot push the next date out of range. */
const MAX_INTERVAL = 366;

const day = z.string().refine(isValidDay, 'must be a real date as YYYY-MM-DD');
const positiveMoney = moneyString.refine((v) => Big(v).gt(0), 'must be greater than zero');

const createBody = z
  .object({
    name: z.string().trim().min(1).max(200),
    accountId: z.string().min(1),
    categoryId: z.string().min(1).nullish(),
    type: z.enum(schema.TRANSACTION_TYPES),
    amount: positiveMoney,
    note: z.string().max(2048).nullish(),
    unit: z.enum(RECURRENCE_UNITS),
    interval: z.number().int().min(1).max(MAX_INTERVAL).default(1),
    startDate: day,
    endDate: day.nullish(),
    autoRecord: z.boolean().default(false),
  })
  .refine((b) => !b.endDate || b.endDate >= b.startDate, { message: 'endDate must not be before startDate' });

/** The schedule (`unit`, `interval`, `startDate`) and the account are fixed once a rule exists. */
const patchBody = z
  .object({
    name: createBody.shape.name,
    categoryId: z.string().min(1).nullable(),
    amount: positiveMoney,
    note: z.string().max(2048).nullable(),
    endDate: day.nullable(),
    autoRecord: z.boolean(),
    status: z.enum(schema.RECURRING_STATUSES),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' });

const notFound = { error: 'NotFoundError' } as const;

type Row = typeof schema.recurringPayments.$inferSelect;
const toDto = (row: Row, refAmount: string | null): RecurringPaymentDto => ({
  id: row.id,
  name: row.name,
  accountId: row.accountId,
  categoryId: row.categoryId,
  type: row.type,
  amount: row.amount,
  refAmount,
  note: row.note,
  unit: row.unit,
  interval: row.interval,
  startDate: row.startDate,
  endDate: row.endDate,
  nextDate: row.nextDate,
  autoRecord: row.autoRecord,
  status: row.status,
});

/**
 * The rules as DTOs, each with its amount in the base currency at the newest rate stored on or before now. One
 * converter serves the whole list, so each currency's rate is looked up once.
 */
async function toDtos(db: Db, userId: string, isDemo: boolean, rows: Row[]): Promise<RecurringPaymentDto[]> {
  if (rows.length === 0) return [];
  const a = schema.accounts;
  const [converter, accounts] = await Promise.all([
    refConverter(db, userId, isDemo),
    db.select({ id: a.id, currencyCode: a.currencyCode }).from(a).where(eq(a.userId, userId)),
  ]);
  const currencyOf = new Map(accounts.map((account) => [account.id, account.currencyCode]));
  const time = new Date();
  return Promise.all(
    rows.map(async (row) => {
      const currencyCode = currencyOf.get(row.accountId);
      const refAmount =
        currencyCode === undefined ? null : await converter.convert({ currencyCode, amount: row.amount, time });
      return toDto(row, refAmount);
    }),
  );
}

export const recurringRoute = new Hono<AppEnv>()
  /** Rules by next date, those that have ended last. */
  .get('/recurring', async (c) => {
    const t = schema.recurringPayments;
    const db = getDb(c.env.DB);
    const rows = await db
      .select()
      .from(t)
      .where(eq(t.userId, c.get('userId')))
      .orderBy(sql`${t.nextDate} IS NULL`, asc(t.nextDate), asc(t.name), asc(t.id));
    return c.json(await toDtos(db, c.get('userId'), c.get('isDemo'), rows));
  })
  .post('/recurring', validate('json', createBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    const [account] = await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, body.accountId), eq(schema.accounts.userId, userId)));
    if (!account) return c.json({ error: 'NotFoundError', message: 'unknown account' }, 404);
    await assertOwnCategory(db, userId, body.categoryId);

    const [row] = await db
      .insert(schema.recurringPayments)
      .values({ ...body, userId, nextDate: body.startDate })
      .returning();
    const [dto] = await toDtos(db, userId, c.get('isDemo'), [row!]);
    return c.json(dto!, 201);
  })
  .patch('/recurring/:id', validate('json', patchBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const t = schema.recurringPayments;
    const body = c.req.valid('json');
    const [current] = await db
      .select()
      .from(t)
      .where(and(eq(t.id, c.req.param('id')), eq(t.userId, userId)));
    if (!current) return c.json(notFound, 404);
    if (body.categoryId) await assertOwnCategory(db, userId, body.categoryId);
    if (body.endDate && body.endDate < current.startDate) {
      return c.json({ error: 'ValidationError', message: 'endDate must not be before startDate' }, 422);
    }
    // A new end date can end the rule early; it never revives a rule that already ended.
    const endDate = body.endDate === undefined ? current.endDate : body.endDate;
    const nextDate = current.nextDate && endDate && current.nextDate > endDate ? null : current.nextDate;
    const [row] = await db
      .update(t)
      .set({ ...body, nextDate })
      .where(eq(t.id, current.id))
      .returning();
    const [dto] = await toDtos(db, userId, c.get('isDemo'), [row!]);
    return c.json(dto!);
  })
  .delete('/recurring/:id', async (c) => {
    const t = schema.recurringPayments;
    const deleted = await getDb(c.env.DB)
      .delete(t)
      .where(and(eq(t.id, c.req.param('id')), eq(t.userId, c.get('userId'))))
      .returning({ id: t.id });
    return deleted.length ? c.body(null, 204) : c.json(notFound, 404);
  })
  /** Records the next occurrence now, whenever it falls, and moves on to the one after. */
  .post('/recurring/:id/record', async (c) => {
    const userId = c.get('userId');
    const t = schema.recurringPayments;
    const [rule] = await getDb(c.env.DB)
      .select()
      .from(t)
      .where(and(eq(t.id, c.req.param('id')), eq(t.userId, userId)));
    if (!rule) return c.json(notFound, 404);
    if (!rule.nextDate) return c.json({ error: 'nothing_to_record' }, 409);
    const recorded = await c.env.LEDGER.getByName(userId).recordRecurring(rule.id, { limit: 1 });
    return c.json({ recorded });
  })
  /** Moves past the next occurrence without recording it. */
  .post('/recurring/:id/skip', async (c) => {
    const db = getDb(c.env.DB);
    const t = schema.recurringPayments;
    const [rule] = await db
      .select()
      .from(t)
      .where(and(eq(t.id, c.req.param('id')), eq(t.userId, c.get('userId'))));
    if (!rule) return c.json(notFound, 404);
    if (!rule.nextDate) return c.json({ error: 'nothing_to_record' }, 409);
    // Guarded by the date that was read, so a record or skip that raced this one is not skipped over as well.
    const [row] = await db
      .update(t)
      .set({ nextDate: advance(rule, rule.nextDate) })
      .where(and(eq(t.id, rule.id), eq(t.nextDate, rule.nextDate)))
      .returning();
    if (!row) return c.json({ error: 'ConcurrencyError' }, 409);
    const [dto] = await toDtos(db, c.get('userId'), c.get('isDemo'), [row]);
    return c.json(dto!);
  });
