import Big from 'big.js';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import type { GoalDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { allocateBalances, type GoalLink } from '../lib/goal-allocation';
import { findRate } from '../lib/rates';
import { moneyString, validate } from '../lib/validation';

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const MAX_GOAL_ACCOUNTS = 50;

const positiveMoney = moneyString.refine((v) => Big(v).gt(0), 'must be greater than zero');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');
const percent = z
  .string()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'must be a percent with at most two decimals')
  .refine((v) => Big(v).gt(0) && Big(v).lte(100), 'must be above 0 and at most 100');

const createBody = z.object({
  name: z.string().trim().min(1).max(100),
  currencyCode: z.string().min(1),
  targetAmount: positiveMoney,
  targetDate: day.nullish(),
});
const patchBody = z
  .object({
    name: createBody.shape.name,
    targetAmount: positiveMoney,
    targetDate: day.nullable(),
    status: z.enum(schema.GOAL_STATUSES),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' });
const accountsBody = z.object({
  accounts: z
    .array(
      z
        .object({
          accountId: z.string().min(1),
          sharePercent: percent.optional(),
          fixedAmount: positiveMoney.optional(),
        })
        .refine((a) => (a.sharePercent === undefined) !== (a.fixedAmount === undefined), {
          message: 'set exactly one of sharePercent and fixedAmount',
        }),
    )
    .max(MAX_GOAL_ACCOUNTS),
});

const notFound = { error: 'NotFoundError' } as const;
/** Goals in these statuses keep their links: shares count toward an account's 100% and fixed amounts take balance. */
const HOLDING = ['active', 'paused'] as const;

/** Whole calendar months from `now` to the `YYYY-MM-DD` date, at least one. */
function monthsUntil(date: string, now: Date): number {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return Math.max(1, (year - now.getUTCFullYear()) * 12 + (month - 1 - now.getUTCMonth()));
}

async function listGoals(db: Db, userId: string, isDemo: boolean, now: Date): Promise<GoalDto[]> {
  const [goals, accounts] = await Promise.all([
    db
      .select()
      .from(schema.goals)
      .where(eq(schema.goals.userId, userId))
      .orderBy(asc(schema.goals.createdAt), asc(schema.goals.id)),
    db
      .select({
        id: schema.accounts.id,
        balance: schema.accounts.currentBalance,
        currencyCode: schema.accounts.currencyCode,
      })
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, userId)),
  ]);
  const links = goals.length
    ? await db
        .select({ link: schema.goalAccounts })
        .from(schema.goalAccounts)
        .innerJoin(schema.accounts, eq(schema.accounts.id, schema.goalAccounts.accountId))
        .where(eq(schema.accounts.userId, userId))
    : [];

  // Goals are in creation order, which is the order fixed amounts are served in.
  const holding = new Set(goals.filter((g) => (HOLDING as readonly string[]).includes(g.status)).map((g) => g.id));
  const order = new Map(goals.map((g, i) => [g.id, i]));
  const live: GoalLink[] = links
    .map(({ link }) => link)
    .filter((link) => holding.has(link.goalId))
    .sort((a, b) => order.get(a.goalId)! - order.get(b.goalId)!);
  const backed = allocateBalances(new Map(accounts.map((a) => [a.id, a.balance])), live);

  // What an account backs is counted in the account's currency; a goal in another currency sees it at the latest
  // stored rate. Without a rate the account backs nothing yet and is flagged, so the gap is visible, not silent.
  const today = now.toISOString().slice(0, 10);
  const accountCurrency = new Map(accounts.map((a) => [a.id, a.currencyCode]));
  const decimals = new Map(
    (
      await db.select({ code: schema.currencies.code, decimals: schema.currencies.decimals }).from(schema.currencies)
    ).map((c) => [c.code, c.decimals]),
  );
  const includeSample = isDemo;
  const rates = new Map<string, Promise<Awaited<ReturnType<typeof findRate>>>>();
  const rateFor = (from: string, to: string) => {
    const key = `${from}|${to}`;
    if (!rates.has(key)) rates.set(key, findRate(db, from, to, today, { includeSample }));
    return rates.get(key)!;
  };

  return Promise.all(
    goals.map(async (goal) => {
      const own = links.map(({ link }) => link).filter((link) => link.goalId === goal.id);
      const accountsDto = await Promise.all(
        own.map(async (link) => {
          const native = backed.get(`${goal.id}|${link.accountId}`) ?? Big(0);
          const from = accountCurrency.get(link.accountId) ?? goal.currencyCode;
          const quote = from === goal.currencyCode ? { rate: '1' } : await rateFor(from, goal.currencyCode);
          return {
            accountId: link.accountId,
            sharePercent: link.sharePercent,
            fixedAmount: link.fixedAmount,
            backed: (quote ? native.times(quote.rate).round(decimals.get(goal.currencyCode) ?? 2) : Big(0)).toFixed(),
            rateMissing: quote === null,
          };
        }),
      );
      const total = accountsDto.reduce((sum, a) => sum.plus(a.backed), Big(0));
      const target = Big(goal.targetAmount);
      const remaining = target.minus(total).lt(0) ? Big(0) : target.minus(total);
      const reached = total.gte(target);
      const overdue = !reached && goal.targetDate !== null && goal.targetDate < now.toISOString().slice(0, 10);
      return {
        id: goal.id,
        name: goal.name,
        currencyCode: goal.currencyCode,
        targetAmount: goal.targetAmount,
        targetDate: goal.targetDate,
        status: goal.status,
        accounts: accountsDto,
        backed: total.toFixed(),
        remaining: remaining.toFixed(),
        percent: reached ? 100 : total.div(target).times(100).round(0, Big.roundDown).toNumber(),
        progress: reached ? 'reached' : overdue ? 'overdue' : own.length === 0 ? 'no_accounts' : 'in_progress',
        monthlyNeeded:
          reached || !goal.targetDate
            ? null
            : remaining.div(monthsUntil(goal.targetDate, now)).round(2, Big.roundUp).toFixed(),
      };
    }),
  );
}

export const goalsRoute = new Hono<AppEnv>()
  .get('/goals', async (c) => c.json(await listGoals(getDb(c.env.DB), c.get('userId'), c.get('isDemo'), new Date())))
  .post('/goals', validate('json', createBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    const [currency] = await db
      .select({ code: schema.currencies.code })
      .from(schema.currencies)
      .where(eq(schema.currencies.code, body.currencyCode));
    if (!currency) return c.json({ error: 'ValidationError', message: 'unknown currency' }, 422);
    const [row] = await db
      .insert(schema.goals)
      .values({
        userId,
        name: body.name,
        currencyCode: body.currencyCode,
        targetAmount: body.targetAmount,
        targetDate: body.targetDate,
      })
      .returning();
    return c.json(
      (await listGoals(db, userId, c.get('isDemo'), new Date())).find((g) => g.id === row!.id),
      201,
    );
  })
  .patch('/goals/:id', validate('json', patchBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const id = c.req.param('id');
    const updated = await db
      .update(schema.goals)
      .set(c.req.valid('json'))
      .where(and(eq(schema.goals.id, id), eq(schema.goals.userId, userId)))
      .returning({ id: schema.goals.id });
    if (!updated.length) return c.json(notFound, 404);
    return c.json((await listGoals(db, userId, c.get('isDemo'), new Date())).find((g) => g.id === id));
  })
  .delete('/goals/:id', async (c) => {
    const deleted = await getDb(c.env.DB)
      .delete(schema.goals)
      .where(and(eq(schema.goals.id, c.req.param('id')), eq(schema.goals.userId, c.get('userId'))))
      .returning({ id: schema.goals.id });
    return deleted.length ? c.body(null, 204) : c.json(notFound, 404);
  })
  /**
   * Replaces the accounts that back a goal. An account may be in another currency than the goal; a fixed amount is
   * taken from the account's balance, so it is in the account's currency. Shares fit within 100% per account.
   */
  .put('/goals/:id/accounts', validate('json', accountsBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const id = c.req.param('id');
    const [goal] = await db
      .select()
      .from(schema.goals)
      .where(and(eq(schema.goals.id, id), eq(schema.goals.userId, userId)));
    if (!goal) return c.json(notFound, 404);

    const requested = c.req.valid('json').accounts;
    const ids = requested.map((a) => a.accountId);
    if (new Set(ids).size !== ids.length)
      return c.json({ error: 'ValidationError', message: 'duplicate account' }, 422);

    const owned = ids.length
      ? await db
          .select({ id: schema.accounts.id })
          .from(schema.accounts)
          .where(and(eq(schema.accounts.userId, userId), inArray(schema.accounts.id, ids)))
      : [];
    if (owned.length !== ids.length) return c.json({ error: 'NotFoundError', message: 'unknown account' }, 404);

    // Shares that other goals already hold on the same accounts count toward the 100% an account can hand out.
    const shared = ids.length
      ? await db
          .select({ accountId: schema.goalAccounts.accountId, share: schema.goalAccounts.sharePercent })
          .from(schema.goalAccounts)
          .innerJoin(schema.goals, eq(schema.goals.id, schema.goalAccounts.goalId))
          .where(
            and(
              inArray(schema.goalAccounts.accountId, ids),
              ne(schema.goalAccounts.goalId, id),
              inArray(schema.goals.status, [...HOLDING]),
            ),
          )
      : [];
    if (goal.status !== 'archived') {
      for (const accountId of ids) {
        const used = shared
          .filter((row) => row.accountId === accountId && row.share)
          .reduce((sum, row) => sum.plus(row.share!), Big(0));
        const mine = requested.find((a) => a.accountId === accountId)?.sharePercent ?? '0';
        if (used.plus(mine).gt(100)) return c.json({ error: 'share_over_capacity', accountId }, 409);
      }
    }

    await db.batch([
      db.delete(schema.goalAccounts).where(eq(schema.goalAccounts.goalId, id)),
      ...requested.map((a) =>
        db.insert(schema.goalAccounts).values({
          goalId: id,
          accountId: a.accountId,
          sharePercent: a.sharePercent ?? null,
          fixedAmount: a.fixedAmount ?? null,
        }),
      ),
    ]);
    return c.json((await listGoals(db, userId, c.get('isDemo'), new Date())).find((g) => g.id === id));
  });
