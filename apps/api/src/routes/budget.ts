import Big from 'big.js';
import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import {
  budgetGroupBody,
  budgetLineBody,
  budgetLinePatchBody,
  budgetNoteBody,
  budgetPace,
  lineForCategory,
  MONTH_PATTERN,
  monthBounds,
  monthsEndingAt,
  PACE_HISTORY_MONTHS,
  type BudgetDto,
  type BudgetTotalsDto,
  type MonthSpend,
} from '@mt/shared';

import type { AppEnv } from '../env';
import { carriedInto } from '../lib/budget-carry';
import { getDb, type Db } from '../lib/db';
import { countedTransactions } from '../lib/stats';
import { moneyString, validate } from '../lib/validation';

const month = z.string().regex(MONTH_PATTERN, 'must be YYYY-MM');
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

/** Whether the group exists and is the user's. */
async function ownsGroup(db: Db, userId: string, groupId: string) {
  const [row] = await db
    .select({ id: schema.budgetLineGroups.id })
    .from(schema.budgetLineGroups)
    .where(and(eq(schema.budgetLineGroups.id, groupId), eq(schema.budgetLineGroups.userId, userId)));
  return Boolean(row);
}

/** Whether the line exists and is the user's. */
async function ownsLine(db: Db, userId: string, lineId: string) {
  const [row] = await db
    .select({ id: schema.budgetLines.id })
    .from(schema.budgetLines)
    .where(and(eq(schema.budgetLines.id, lineId), eq(schema.budgetLines.userId, userId)));
  return Boolean(row);
}

const sumOf = <T>(items: T[], pick: (item: T) => string) =>
  items.reduce((total, item) => total.plus(pick(item)), new Big(0));

/** The sums of lines' figures; `remaining` is derived, so `carriedIn + assigned - spent = remaining` holds exactly. */
function totalsOf(lines: { assigned: string; carriedIn: string; spent: string }[]): BudgetTotalsDto {
  const assigned = sumOf(lines, (l) => l.assigned);
  const carriedIn = sumOf(lines, (l) => l.carriedIn);
  const spent = sumOf(lines, (l) => l.spent);
  return {
    assigned: assigned.toFixed(),
    carriedIn: carriedIn.toFixed(),
    spent: spent.toFixed(),
    remaining: assigned.plus(carriedIn).minus(spent).toFixed(),
  };
}

const daysIn = (forMonth: string) => {
  const { start, end } = monthBounds(forMonth);
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
};

export const budgetRoute = new Hono<AppEnv>()
  /** Lines of a month with what was assigned, what was spent and what remains. */
  .get('/budget', validate('query', z.object({ month: month.default(currentMonth) })), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { month: selected } = c.req.valid('query');
    const [settings, lines, lineCategories, assignments, nodes, groups, monthNotes, lineNotes] = await Promise.all([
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
      db
        .select()
        .from(schema.budgetLineGroups)
        .where(eq(schema.budgetLineGroups.userId, userId))
        .orderBy(asc(schema.budgetLineGroups.createdAt), asc(schema.budgetLineGroups.id)),
      db
        .select({ note: schema.budgetMonthNotes.note })
        .from(schema.budgetMonthNotes)
        .where(and(eq(schema.budgetMonthNotes.userId, userId), eq(schema.budgetMonthNotes.month, selected))),
      db
        .select({ lineId: schema.budgetLineNotes.lineId, note: schema.budgetLineNotes.note })
        .from(schema.budgetLineNotes)
        .innerJoin(schema.budgetLines, eq(schema.budgetLines.id, schema.budgetLineNotes.lineId))
        .where(and(eq(schema.budgetLines.userId, userId), eq(schema.budgetLineNotes.month, selected))),
    ]);

    const assignedByLine = new Map<string, Map<string, Big>>();
    for (const row of assignments) {
      assignedByLine.set(row.lineId, (assignedByLine.get(row.lineId) ?? new Map()).set(row.month, new Big(row.amount)));
    }
    // Spending is read from the first month any carrying line needs, otherwise from the selected month only.
    const carryStarts = lines.flatMap((line) =>
      line.carry === 'none' ? [] : [[...(assignedByLine.get(line.id)?.keys() ?? [])].sort()[0] ?? selected],
    );
    // The current month's pace also reads the months before it, as far back as the usual pace looks.
    const today = new Date();
    const paceMonths =
      selected === today.toISOString().slice(0, 7) ? monthsEndingAt(selected, PACE_HISTORY_MONTHS + 1) : [];
    const firstMonth = [selected, ...carryStarts, ...paceMonths].sort()[0]!;
    const rows = await countedTransactions(db, userId, monthBounds(firstMonth).start, monthBounds(selected).end);

    const lineOf = new Map(lineCategories.map((row) => [row.categoryId, row.lineId]));
    // Spending per line (`null`: no line) and month.
    const spentByLine = new Map<string | null, Map<string, Big>>();
    // Net spending of a line in the months before the selected one, by month and day of the month.
    const priorDays = new Map<string, Map<string, Map<number, Big>>>();
    for (const row of rows) {
      const key = lineForCategory(row.categoryId, nodes, lineOf);
      // Income only offsets spending as a refund inside a line; income elsewhere (a salary) is not a refund.
      if (key === null && row.type === 'income') continue;
      const signed = row.type === 'expense' ? new Big(row.refAmount) : new Big(row.refAmount).times(-1);
      const months = spentByLine.get(key) ?? new Map<string, Big>();
      const rowMonth = row.time.toISOString().slice(0, 7);
      months.set(rowMonth, (months.get(rowMonth) ?? new Big(0)).plus(signed));
      spentByLine.set(key, months);
      if (key !== null && paceMonths.slice(0, -1).includes(rowMonth)) {
        const byMonth = priorDays.get(key) ?? new Map<string, Map<number, Big>>();
        const byDay = byMonth.get(rowMonth) ?? new Map<number, Big>();
        byDay.set(row.time.getUTCDate(), (byDay.get(row.time.getUTCDate()) ?? new Big(0)).plus(signed));
        byMonth.set(rowMonth, byDay);
        priorDays.set(key, byMonth);
      }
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
        groupId: line.groupId,
        note: lineNotes.find((row) => row.lineId === line.id)?.note ?? null,
        assigned: a.toFixed(),
        carriedIn: carried.toFixed(),
        spent: s.toFixed(),
        remaining: a.plus(carried).minus(s).toFixed(),
      };
    });
    const totals = totalsOf(result);
    const history: Record<string, MonthSpend[]> = {};
    for (const [lineId, byMonth] of priorDays) {
      history[lineId] = [...byMonth].map(([priorMonth, byDay]) => ({
        days: daysIn(priorMonth),
        spend: [...byDay].map(([day, amount]) => ({ day, amount: amount.toFixed() })),
      }));
    }

    const body: BudgetDto = {
      month: selected,
      currencyCode: settings[0]?.code ?? null,
      lines: result,
      groups: groups.map((group) => ({
        id: group.id,
        name: group.name,
        totals: totalsOf(result.filter((line) => line.groupId === group.id)),
      })),
      note: monthNotes[0]?.note ?? null,
      pace: budgetPace({ lines: result, totals, month: selected, today, history }),
      unbudgeted: (spentByLine.get(null)?.get(selected) ?? zero).toFixed(),
      totals,
    };
    return c.json(body);
  })
  .post('/budget/lines', validate('json', budgetLineBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const body = c.req.valid('json');
    if (body.groupId && !(await ownsGroup(db, userId, body.groupId))) return c.json(notFound, 404);
    const [line] = await db
      .insert(schema.budgetLines)
      .values({ userId, name: body.name, carry: body.carry, groupId: body.groupId ?? null })
      .returning();
    const problem = await setLineCategories(db, userId, line!.id, body.categoryIds);
    if (problem) {
      // The line was just created, so a refused category set leaves nothing behind.
      await db.delete(schema.budgetLines).where(eq(schema.budgetLines.id, line!.id));
      return problem === 'unknown_category' ? c.json(notFound, 404) : c.json({ error: problem }, 409);
    }
    return c.json(
      {
        id: line!.id,
        name: line!.name,
        carry: line!.carry,
        groupId: line!.groupId,
        categoryIds: [...new Set(body.categoryIds)],
      },
      201,
    );
  })
  .patch('/budget/lines/:id', validate('json', budgetLinePatchBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const id = c.req.param('id');
    const body = c.req.valid('json');
    const [line] = await db
      .select()
      .from(schema.budgetLines)
      .where(and(eq(schema.budgetLines.id, id), eq(schema.budgetLines.userId, userId)));
    if (!line) return c.json(notFound, 404);
    if (body.groupId && !(await ownsGroup(db, userId, body.groupId))) return c.json(notFound, 404);
    if (body.categoryIds) {
      const problem = await setLineCategories(db, userId, id, body.categoryIds);
      if (problem) return problem === 'unknown_category' ? c.json(notFound, 404) : c.json({ error: problem }, 409);
    }
    const changes = { name: body.name, carry: body.carry, groupId: body.groupId };
    if (Object.values(changes).some((value) => value !== undefined)) {
      await db.update(schema.budgetLines).set(changes).where(eq(schema.budgetLines.id, id));
    }
    return c.json({
      id,
      name: body.name ?? line.name,
      carry: body.carry ?? line.carry,
      groupId: body.groupId === undefined ? line.groupId : body.groupId,
    });
  })
  /** Deleting a line drops its categories and assignments (cascade); transactions are untouched. */
  .delete('/budget/lines/:id', async (c) => {
    const deleted = await getDb(c.env.DB)
      .delete(schema.budgetLines)
      .where(and(eq(schema.budgetLines.id, c.req.param('id')), eq(schema.budgetLines.userId, c.get('userId'))))
      .returning({ id: schema.budgetLines.id });
    return deleted.length ? c.body(null, 204) : c.json(notFound, 404);
  })
  .post('/budget/groups', validate('json', budgetGroupBody), async (c) => {
    const [group] = await getDb(c.env.DB)
      .insert(schema.budgetLineGroups)
      .values({ userId: c.get('userId'), name: c.req.valid('json').name })
      .returning();
    return c.json({ id: group!.id, name: group!.name }, 201);
  })
  .patch('/budget/groups/:id', validate('json', budgetGroupBody), async (c) => {
    const [group] = await getDb(c.env.DB)
      .update(schema.budgetLineGroups)
      .set({ name: c.req.valid('json').name })
      .where(
        and(eq(schema.budgetLineGroups.id, c.req.param('id')), eq(schema.budgetLineGroups.userId, c.get('userId'))),
      )
      .returning();
    return group ? c.json({ id: group.id, name: group.name }) : c.json(notFound, 404);
  })
  /** Deleting a group keeps its lines: the database ungroups them (`on delete set null`). */
  .delete('/budget/groups/:id', async (c) => {
    const deleted = await getDb(c.env.DB)
      .delete(schema.budgetLineGroups)
      .where(
        and(eq(schema.budgetLineGroups.id, c.req.param('id')), eq(schema.budgetLineGroups.userId, c.get('userId'))),
      )
      .returning({ id: schema.budgetLineGroups.id });
    return deleted.length ? c.body(null, 204) : c.json(notFound, 404);
  })
  /** Sets the note of a month; `null` or a blank note deletes it. */
  .put('/budget/notes/:month', validate('json', budgetNoteBody), async (c) => {
    const db = getDb(c.env.DB);
    const forMonth = month.safeParse(c.req.param('month'));
    if (!forMonth.success) return c.json({ error: 'ValidationError', message: 'month must be YYYY-MM' }, 422);
    const userId = c.get('userId');
    const { note } = c.req.valid('json');
    const n = schema.budgetMonthNotes;
    if (note === null) {
      await db.delete(n).where(and(eq(n.userId, userId), eq(n.month, forMonth.data)));
    } else {
      await db
        .insert(n)
        .values({ userId, month: forMonth.data, note })
        .onConflictDoUpdate({ target: [n.userId, n.month], set: { note } });
    }
    return c.json({ month: forMonth.data, note });
  })
  /** Sets the note of a line for a month; `null` or a blank note deletes it. */
  .put('/budget/lines/:id/notes/:month', validate('json', budgetNoteBody), async (c) => {
    const db = getDb(c.env.DB);
    const forMonth = month.safeParse(c.req.param('month'));
    if (!forMonth.success) return c.json({ error: 'ValidationError', message: 'month must be YYYY-MM' }, 422);
    const lineId = c.req.param('id');
    if (!(await ownsLine(db, c.get('userId'), lineId))) return c.json(notFound, 404);
    const { note } = c.req.valid('json');
    const n = schema.budgetLineNotes;
    if (note === null) {
      await db.delete(n).where(and(eq(n.lineId, lineId), eq(n.month, forMonth.data)));
    } else {
      await db
        .insert(n)
        .values({ lineId, month: forMonth.data, note })
        .onConflictDoUpdate({ target: [n.lineId, n.month], set: { note } });
    }
    return c.json({ month: forMonth.data, note });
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
