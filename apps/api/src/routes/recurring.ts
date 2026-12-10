import Big from 'big.js';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import {
  DEFAULT_RECURRING_KIND,
  INSTALLMENT_NEEDS_END_DATE,
  isValidDay,
  RECURRENCE_UNITS,
  RECURRING_KINDS,
} from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { assertOwnCategory } from '../lib/ownership';
import { parseRecordBody } from '../lib/record-body';
import { assertKnownCurrency, variableAmountConflict } from '../lib/recurring';
import { acceptCandidate, dismissCandidate, loadRecurringCandidates } from '../lib/recurring-candidates';
import { toRecurringDtos } from '../lib/recurring-dto';
import { moneyString, validate } from '../lib/validation';

/** Longest step a rule may take, so a typo cannot push the next date out of range. */
const MAX_INTERVAL = 366;

/** A candidate's signature as the list gave it: it holds a whole transaction note. */
const candidateSignature = z.string().min(1).max(10_000);
const dismissBody = z.object({ signature: candidateSignature });

const day = z.string().refine(isValidDay, 'must be a real date as YYYY-MM-DD');
const positiveMoney = moneyString.refine((v) => Big(v).gt(0), 'must be greater than zero');

const createBody = z
  .object({
    name: z.string().trim().min(1).max(200),
    accountId: z.string().min(1),
    categoryId: z.string().min(1).nullish(),
    type: z.enum(schema.TRANSACTION_TYPES),
    kind: z.enum(RECURRING_KINDS).default(DEFAULT_RECURRING_KIND),
    amount: positiveMoney,
    /** Without one the rule is in its account's currency. */
    currencyCode: z.string().min(1).max(10).optional(),
    variableAmount: z.boolean().default(false),
    note: z.string().max(2048).nullish(),
    unit: z.enum(RECURRENCE_UNITS),
    interval: z.number().int().min(1).max(MAX_INTERVAL).default(1),
    startDate: day,
    endDate: day.nullish(),
    autoRecord: z.boolean().default(false),
    /** Set when the rule is made from a suggestion, which is then not offered again. */
    candidateSignature: candidateSignature.optional(),
  })
  .refine((b) => !b.endDate || b.endDate >= b.startDate, { message: 'endDate must not be before startDate' })
  .refine((b) => b.kind !== 'installment' || b.endDate, { message: INSTALLMENT_NEEDS_END_DATE, path: ['endDate'] })
  .superRefine((b, ctx) => {
    const conflict = variableAmountConflict(b);
    if (conflict) ctx.addIssue({ code: 'custom', message: conflict.message, path: [conflict.field] });
  });

/** The schedule (`unit`, `interval`, `startDate`) and the account are fixed once a rule exists. */
const patchBody = z
  .object({
    name: createBody.shape.name,
    kind: z.enum(RECURRING_KINDS),
    categoryId: z.string().min(1).nullable(),
    amount: positiveMoney,
    currencyCode: createBody.shape.currencyCode.unwrap(),
    variableAmount: z.boolean(),
    note: z.string().max(2048).nullable(),
    endDate: day.nullable(),
    autoRecord: z.boolean(),
    status: z.enum(schema.RECURRING_STATUSES),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' })
  // An amount means nothing without its currency, so a new currency never reinterprets the stored number.
  .refine((b) => b.currencyCode === undefined || b.amount !== undefined, {
    message: 'send amount together with currencyCode',
    path: ['amount'],
  });

const notFound = { error: 'NotFoundError' } as const;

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
    return c.json(await toRecurringDtos(db, c.get('userId'), c.get('isDemo'), rows));
  })
  /** Suggested recurring payments, found in the transaction history on each request. */
  .get('/recurring/candidates', async (c) => {
    const today = new Date().toISOString().slice(0, 10);
    return c.json(await loadRecurringCandidates(getDb(c.env.DB), c.get('userId'), today));
  })
  .post('/recurring/candidates/dismiss', validate('json', dismissBody), async (c) => {
    await dismissCandidate(getDb(c.env.DB), c.get('userId'), c.req.valid('json').signature);
    return c.body(null, 204);
  })
  .post('/recurring', validate('json', createBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { candidateSignature, ...body } = c.req.valid('json');
    const [account] = await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, body.accountId), eq(schema.accounts.userId, userId)));
    if (!account) return c.json({ error: 'NotFoundError', message: 'unknown account' }, 404);
    await assertOwnCategory(db, userId, body.categoryId);
    await assertKnownCurrency(db, body.currencyCode);

    const insert = db
      .insert(schema.recurringPayments)
      .values({ ...body, userId, nextDate: body.startDate })
      .returning();
    // One batch, so a suggestion is resolved exactly when its rule exists.
    const [row] = candidateSignature
      ? (await db.batch([insert, acceptCandidate(db, userId, candidateSignature)]))[0]
      : await insert;
    const [dto] = await toRecurringDtos(db, userId, c.get('isDemo'), [row!]);
    return c.json(dto!, 201);
  })
  .patch('/recurring/:id', validate('json', patchBody), async (c) => {
    const userId = c.get('userId');
    const row = await c.env.LEDGER.getByName(userId).updateRecurring(c.req.param('id'), c.req.valid('json'));
    const [dto] = await toRecurringDtos(getDb(c.env.DB), userId, c.get('isDemo'), [row]);
    return c.json(dto!);
  })
  /** Deletes the rule; its transactions stay, no longer marked as paying it. */
  .delete('/recurring/:id', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).deleteRecurring(c.req.param('id'));
    return c.body(null, 204);
  })
  /** Records the next occurrence now, whenever it falls, at the entered amount if any, and moves on to the one after. */
  .post('/recurring/:id/record', async (c) => {
    const userId = c.get('userId');
    const body = await parseRecordBody(c.req);
    if (!body.success) return c.json({ error: 'validation_error', issues: body.error.issues }, 422);
    const t = schema.recurringPayments;
    const [rule] = await getDb(c.env.DB)
      .select()
      .from(t)
      .where(and(eq(t.id, c.req.param('id')), eq(t.userId, userId)));
    if (!rule) return c.json(notFound, 404);
    if (!rule.nextDate) return c.json({ error: 'nothing_to_record' }, 409);
    const recorded = await c.env.LEDGER.getByName(userId).recordRecurring(rule.id, {
      limit: 1,
      amount: body.data.amount,
    });
    return c.json({ recorded });
  })
  /** Moves past the next occurrence without recording it. */
  .post('/recurring/:id/skip', async (c) => {
    const userId = c.get('userId');
    const result = await c.env.LEDGER.getByName(userId).skipRecurring(c.req.param('id'));
    if (!result.ok) return c.json({ error: result.error }, 409);
    const [dto] = await toRecurringDtos(getDb(c.env.DB), userId, c.get('isDemo'), [result.rule]);
    return c.json(dto!);
  });
