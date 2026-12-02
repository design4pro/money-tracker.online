import Big from 'big.js';
import { and, asc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { lineForCategory, MONTH_PATTERN, monthBounds, type BudgetDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { moneyString, validate } from '../lib/validation';

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const MAX_LINE_CATEGORIES = 50;

const month = z.string().regex(MONTH_PATTERN, 'must be YYYY-MM');
const lineBody = z.object({
  name: z.string().trim().min(1).max(200),
  categoryIds: z.array(z.string().min(1)).max(MAX_LINE_CATEGORIES).default([]),
});
const patchBody = lineBody.partial().refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' });
const assignBody = z.object({ amount: moneyString.refine((v) => !v.startsWith('-'), 'must not be negative') });

const currentMonth = () => new Date().toISOString().slice(0, 7);
const notFound = { error: 'NotFoundError' } as const;

/** Replaces a line's categories. A category that another line holds makes the unique index fail the batch. */
async function setLineCategories(db: Db, userId: string, lineId: string, categoryIds: string[]) {
  const unique = [...new Set(categoryIds)];
  const owned = unique.length
    ? await db
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(and(eq(schema.categories.userId, userId), inArray(schema.categories.id, unique)))
    : [];
  if (owned.length !== unique.length) return 'unknown_category' as const;
  try {
    await db.batch([
      db.delete(schema.budgetLineCategories).where(eq(schema.budgetLineCategories.lineId, lineId)),
      ...unique.map((categoryId) => db.insert(schema.budgetLineCategories).values({ userId, lineId, categoryId })),
    ]);
  } catch (error) {
    if (String((error as { cause?: unknown })?.cause ?? error).includes('UNIQUE')) return 'category_in_other_line';
    throw error;
  }
  return null;
}

export const budgetRoute = new Hono<AppEnv>()
  /** Lines of a month with what was assigned, what was spent and what remains. */
  .get('/budget', validate('query', z.object({ month: month.default(currentMonth) })), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { month: selected } = c.req.valid('query');
    const { start, end } = monthBounds(selected);
    const t = schema.transactions;

    const [settings, lines, lineCategories, assignments, nodes, rows] = await Promise.all([
      db
        .select({ code: schema.userSettings.baseCurrencyCode })
        .from(schema.userSettings)
        .where(eq(schema.userSettings.userId, userId)),
      db
        .select()
        .from(schema.budgetLines)
        .where(eq(schema.budgetLines.userId, userId))
        .orderBy(asc(schema.budgetLines.createdAt), asc(schema.budgetLines.id)),
      db.select().from(schema.budgetLineCategories).where(eq(schema.budgetLineCategories.userId, userId)),
      db
        .select({ lineId: schema.budgetAssignments.lineId, amount: schema.budgetAssignments.amount })
        .from(schema.budgetAssignments)
        .innerJoin(schema.budgetLines, eq(schema.budgetLines.id, schema.budgetAssignments.lineId))
        .where(and(eq(schema.budgetLines.userId, userId), eq(schema.budgetAssignments.month, selected))),
      db
        .select({ id: schema.categories.id, parentId: schema.categories.parentId, type: schema.categories.type })
        .from(schema.categories)
        .where(eq(schema.categories.userId, userId)),
      // Real, non-transfer money movement only; planned and trashed rows and rows excluded from statistics do not count.
      db
        .select({ categoryId: t.categoryId, type: t.type, refAmount: t.refAmount })
        .from(t)
        .where(
          and(
            eq(t.userId, userId),
            isNull(t.deletedAt),
            isNull(t.transferId),
            eq(t.isPlanned, false),
            eq(t.excludeFromStats, false),
            gte(t.time, start),
            lt(t.time, end),
          ),
        ),
    ]);

    const lineOf = new Map(lineCategories.map((row) => [row.categoryId, row.lineId]));
    const spent = new Map<string | null, Big>();
    for (const row of rows) {
      const key = lineForCategory(row.categoryId, nodes, lineOf);
      const signed = row.type === 'expense' ? new Big(row.refAmount) : new Big(row.refAmount).times(-1);
      spent.set(key, (spent.get(key) ?? new Big(0)).plus(signed));
    }
    const assigned = new Map(assignments.map((row) => [row.lineId, new Big(row.amount)]));

    const zero = new Big(0);
    const result = lines.map((line) => {
      const a = assigned.get(line.id) ?? zero;
      const s = spent.get(line.id) ?? zero;
      return {
        id: line.id,
        name: line.name,
        categoryIds: lineCategories.filter((row) => row.lineId === line.id).map((row) => row.categoryId),
        assigned: a.toFixed(),
        spent: s.toFixed(),
        remaining: a.minus(s).toFixed(),
      };
    });
    const sum = (pick: (line: (typeof result)[number]) => string) =>
      result.reduce((total, line) => total.plus(pick(line)), zero);
    const totalAssigned = sum((l) => l.assigned);
    const totalSpent = sum((l) => l.spent);

    const body: BudgetDto = {
      month: selected,
      currencyCode: settings[0]?.code ?? null,
      lines: result,
      unbudgeted: (spent.get(null) ?? zero).toFixed(),
      totals: {
        assigned: totalAssigned.toFixed(),
        spent: totalSpent.toFixed(),
        remaining: totalAssigned.minus(totalSpent).toFixed(),
      },
    };
    return c.json(body);
  })
  .post('/budget/lines', validate('json', lineBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    const [line] = await db.insert(schema.budgetLines).values({ userId, name: body.name }).returning();
    const problem = await setLineCategories(db, userId, line!.id, body.categoryIds);
    if (problem) {
      // The line was just created, so a refused category set leaves nothing behind.
      await db.delete(schema.budgetLines).where(eq(schema.budgetLines.id, line!.id));
      return problem === 'unknown_category' ? c.json(notFound, 404) : c.json({ error: problem }, 409);
    }
    return c.json({ id: line!.id, name: line!.name, categoryIds: [...new Set(body.categoryIds)] }, 201);
  })
  .patch('/budget/lines/:id', validate('json', patchBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const id = c.req.param('id');
    const body = c.req.valid('json');
    const [line] = await db
      .select()
      .from(schema.budgetLines)
      .where(and(eq(schema.budgetLines.id, id), eq(schema.budgetLines.userId, userId)));
    if (!line) return c.json(notFound, 404);
    if (body.categoryIds) {
      const problem = await setLineCategories(db, userId, id, body.categoryIds);
      if (problem) return problem === 'unknown_category' ? c.json(notFound, 404) : c.json({ error: problem }, 409);
    }
    if (body.name) await db.update(schema.budgetLines).set({ name: body.name }).where(eq(schema.budgetLines.id, id));
    return c.json({ id, name: body.name ?? line.name });
  })
  /** Deleting a line drops its categories and assignments (cascade); transactions are untouched. */
  .delete('/budget/lines/:id', async (c) => {
    const deleted = await getDb(c.env.DB)
      .delete(schema.budgetLines)
      .where(and(eq(schema.budgetLines.id, c.req.param('id')), eq(schema.budgetLines.userId, c.get('userId'))))
      .returning({ id: schema.budgetLines.id });
    return deleted.length ? c.body(null, 204) : c.json(notFound, 404);
  })
  /** Sets what a line may spend in a month; `0` removes the assignment. */
  .put('/budget/lines/:id/assignments/:month', validate('json', assignBody), async (c) => {
    const db = getDb(c.env.DB);
    const forMonth = month.safeParse(c.req.param('month'));
    if (!forMonth.success) return c.json({ error: 'ValidationError', message: 'month must be YYYY-MM' }, 422);
    const [line] = await db
      .select({ id: schema.budgetLines.id })
      .from(schema.budgetLines)
      .where(and(eq(schema.budgetLines.id, c.req.param('id')), eq(schema.budgetLines.userId, c.get('userId'))));
    if (!line) return c.json(notFound, 404);

    const amount = new Big(c.req.valid('json').amount);
    const key = { lineId: line.id, month: forMonth.data };
    if (amount.eq(0)) {
      await db
        .delete(schema.budgetAssignments)
        .where(and(eq(schema.budgetAssignments.lineId, key.lineId), eq(schema.budgetAssignments.month, key.month)));
    } else {
      await db
        .insert(schema.budgetAssignments)
        .values({ ...key, amount: amount.toFixed() })
        .onConflictDoUpdate({
          target: [schema.budgetAssignments.lineId, schema.budgetAssignments.month],
          set: { amount: amount.toFixed() },
        });
    }
    return c.json({ ...key, amount: amount.toFixed() });
  });
