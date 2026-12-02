import Big from 'big.js';
import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { lineForCategory, MONTH_PATTERN, monthBounds, type BudgetDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { carriedInto } from '../lib/budget-carry';
import { getDb, type Db } from '../lib/db';
import { countedTransactions } from '../lib/stats';
import { moneyString, validate } from '../lib/validation';

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const MAX_LINE_CATEGORIES = 50;

const month = z.string().regex(MONTH_PATTERN, 'must be YYYY-MM');
const lineFields = {
  name: z.string().trim().min(1).max(200),
  categoryIds: z.array(z.string().min(1)).max(MAX_LINE_CATEGORIES),
  carry: z.enum(schema.BUDGET_CARRY_MODES),
};
const lineBody = z.object({
  ...lineFields,
  categoryIds: lineFields.categoryIds.default([]),
  carry: lineFields.carry.default('none'),
});
// No defaults here: a field left out of an update must stay as it is.
const patchBody = z
  .object(lineFields)
  .partial()
  .refine((b) => Object.keys(b).length > 0, { message: 'nothing to update' });
const copyBody = z.object({ from: month, to: month }).refine((b) => b.from !== b.to, { message: 'months must differ' });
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
    const [settings, lines, lineCategories, assignments, nodes] = await Promise.all([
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
      // The whole history up to the month: a carry chains from a line's first assignment.
      db
        .select({
          lineId: schema.budgetAssignments.lineId,
          month: schema.budgetAssignments.month,
          amount: schema.budgetAssignments.amount,
        })
        .from(schema.budgetAssignments)
        .innerJoin(schema.budgetLines, eq(schema.budgetLines.id, schema.budgetAssignments.lineId))
        .where(and(eq(schema.budgetLines.userId, userId), lte(schema.budgetAssignments.month, selected))),
      db
        .select({ id: schema.categories.id, parentId: schema.categories.parentId, type: schema.categories.type })
        .from(schema.categories)
        .where(eq(schema.categories.userId, userId)),
    ]);

    const assignedByLine = new Map<string, Map<string, Big>>();
    for (const row of assignments) {
      assignedByLine.set(row.lineId, (assignedByLine.get(row.lineId) ?? new Map()).set(row.month, new Big(row.amount)));
    }
    // Spending is read from the first month any carrying line needs, otherwise from the selected month only.
    const carryStarts = lines.flatMap((line) =>
      line.carry === 'none' ? [] : [[...(assignedByLine.get(line.id)?.keys() ?? [])].sort()[0] ?? selected],
    );
    const firstMonth = [selected, ...carryStarts].sort()[0]!;
    const rows = await countedTransactions(db, userId, monthBounds(firstMonth).start, monthBounds(selected).end);

    const lineOf = new Map(lineCategories.map((row) => [row.categoryId, row.lineId]));
    // Spending per line (`null`: no line) and month.
    const spentByLine = new Map<string | null, Map<string, Big>>();
    for (const row of rows) {
      const key = lineForCategory(row.categoryId, nodes, lineOf);
      // Income only offsets spending as a refund inside a line; income elsewhere (a salary) is not a refund.
      if (key === null && row.type === 'income') continue;
      const signed = row.type === 'expense' ? new Big(row.refAmount) : new Big(row.refAmount).times(-1);
      const months = spentByLine.get(key) ?? new Map<string, Big>();
      const rowMonth = row.time.toISOString().slice(0, 7);
      months.set(rowMonth, (months.get(rowMonth) ?? new Big(0)).plus(signed));
      spentByLine.set(key, months);
    }

    const zero = new Big(0);
    const result = lines.map((line) => {
      const history = assignedByLine.get(line.id) ?? new Map<string, Big>();
      const a = history.get(selected) ?? zero;
      const s = spentByLine.get(line.id)?.get(selected) ?? zero;
      const carried = carriedInto(line.carry, selected, history, spentByLine.get(line.id) ?? new Map());
      return {
        id: line.id,
        name: line.name,
        categoryIds: lineCategories.filter((row) => row.lineId === line.id).map((row) => row.categoryId),
        carry: line.carry,
        assigned: a.toFixed(),
        carriedIn: carried.toFixed(),
        spent: s.toFixed(),
        remaining: a.plus(carried).minus(s).toFixed(),
      };
    });
    const sum = (pick: (line: (typeof result)[number]) => string) =>
      result.reduce((total, line) => total.plus(pick(line)), zero);
    const totalAssigned = sum((l) => l.assigned);
    const totalCarried = sum((l) => l.carriedIn);
    const totalSpent = sum((l) => l.spent);

    const body: BudgetDto = {
      month: selected,
      currencyCode: settings[0]?.code ?? null,
      lines: result,
      unbudgeted: (spentByLine.get(null)?.get(selected) ?? zero).toFixed(),
      totals: {
        assigned: totalAssigned.toFixed(),
        carriedIn: totalCarried.toFixed(),
        spent: totalSpent.toFixed(),
        remaining: totalAssigned.plus(totalCarried).minus(totalSpent).toFixed(),
      },
    };
    return c.json(body);
  })
  .post('/budget/lines', validate('json', lineBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    const [line] = await db
      .insert(schema.budgetLines)
      .values({ userId, name: body.name, carry: body.carry })
      .returning();
    const problem = await setLineCategories(db, userId, line!.id, body.categoryIds);
    if (problem) {
      // The line was just created, so a refused category set leaves nothing behind.
      await db.delete(schema.budgetLines).where(eq(schema.budgetLines.id, line!.id));
      return problem === 'unknown_category' ? c.json(notFound, 404) : c.json({ error: problem }, 409);
    }
    return c.json(
      { id: line!.id, name: line!.name, carry: line!.carry, categoryIds: [...new Set(body.categoryIds)] },
      201,
    );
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
    const changes = { name: body.name, carry: body.carry };
    if (changes.name !== undefined || changes.carry !== undefined) {
      await db.update(schema.budgetLines).set(changes).where(eq(schema.budgetLines.id, id));
    }
    return c.json({ id, name: body.name ?? line.name, carry: body.carry ?? line.carry });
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
  })
  /**
   * Copies the assignments of one month to another. A line that already has an assignment in the target month
   * keeps it, so copying never overwrites what was set by hand.
   */
  .post('/budget/copy', validate('json', copyBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { from, to } = c.req.valid('json');
    const a = schema.budgetAssignments;
    const owned = (forMonth: string) =>
      db
        .select({ lineId: a.lineId, amount: a.amount })
        .from(a)
        .innerJoin(schema.budgetLines, eq(schema.budgetLines.id, a.lineId))
        .where(and(eq(schema.budgetLines.userId, userId), eq(a.month, forMonth)));
    const [source, target] = await Promise.all([owned(from), owned(to)]);
    const taken = new Set(target.map((row) => row.lineId));
    const missing = source.filter((row) => !taken.has(row.lineId));
    const [first, ...rest] = missing.map((row) =>
      db.insert(a).values({ lineId: row.lineId, month: to, amount: row.amount }).onConflictDoNothing(),
    );
    if (first) await db.batch([first, ...rest]);
    return c.json({ copied: missing.length });
  });
