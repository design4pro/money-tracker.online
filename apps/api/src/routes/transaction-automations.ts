// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import {
  AUTOMATION_LIMITS,
  createAutomationBody,
  reorderAutomationsBody,
  updateAutomationBody,
  type AutomationAction,
  type AutomationConditions,
  type AutomationPausedReason,
  type TransactionAutomationDto,
} from '@mt/shared';

import type { AppEnv } from '../env';
import { staleReference } from '../lib/automations';
import { getDb } from '../lib/db';
import { validate } from '../lib/validation';

type AutomationRow = typeof schema.transactionAutomations.$inferSelect;

/** The stored bodies were validated when they were written, so they are read back without being checked again. */
const toDto = (row: AutomationRow): TransactionAutomationDto => ({
  id: row.id,
  name: row.name,
  isEnabled: row.isEnabled,
  position: row.position,
  conditions: JSON.parse(row.conditions) as AutomationConditions,
  actions: JSON.parse(row.actions) as AutomationAction[],
  matchCount: row.matchCount,
  lastMatchedAt: row.lastMatchedAt?.toISOString() ?? null,
  pausedReason: row.pausedReason ? (JSON.parse(row.pausedReason) as AutomationPausedReason) : null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const newId = () => crypto.randomUUID().replaceAll('-', '');
const notFound = { error: 'NotFoundError' } as const;

/** Every automation of the user in run order. */
const listOf = async (db: ReturnType<typeof getDb>, userId: string) => {
  const a = schema.transactionAutomations;
  return (await db.select().from(a).where(eq(a.userId, userId)).orderBy(asc(a.position), asc(a.id))).map(toDto);
};

export const transactionAutomationsRoute = new Hono<AppEnv>()
  /** The user's automations in the order they run. */
  .get('/transaction-automations', async (c) => c.json(await listOf(getDb(c.env.DB), c.get('userId'))))
  /** Puts the whole list in the given order. The ids must be exactly the user's automations: a stale list is a 409. */
  .put('/transaction-automations/reorder', validate('json', reorderAutomationsBody), async (c) => {
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    const { ids } = c.req.valid('json');
    const a = schema.transactionAutomations;
    const current = await db.select({ id: a.id }).from(a).where(eq(a.userId, userId));
    if (current.length !== ids.length || !current.every((row) => ids.includes(row.id))) {
      return c.json({ error: 'reorder_stale' }, 409);
    }
    if (ids.length > 0) {
      await c.env.DB.batch(
        ids.map((id, position) =>
          c.env.DB.prepare(
            `UPDATE transaction_automations SET position = ?, updated_at = unixepoch('subsec') * 1000
             WHERE id = ? AND user_id = ?`,
          ).bind(position, id, userId),
        ),
      );
    }
    return c.json(await listOf(db, userId));
  })
  /** Adds an automation after the others; the 101st is refused. Every id it names must be the user's own. */
  .post('/transaction-automations', validate('json', createAutomationBody), async (c) => {
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    const body = c.req.valid('json');
    const stale = await staleReference(db, userId, body);
    if (stale) return c.json({ error: 'stale_reference', path: stale }, 422);

    const id = newId();
    const inserted = await c.env.DB.prepare(
      `INSERT INTO transaction_automations (id, user_id, name, is_enabled, position, conditions, actions)
       SELECT ?1, ?2, ?3, ?4, COALESCE(MAX(position) + 1, 0), ?5, ?6
       FROM transaction_automations WHERE user_id = ?2
       HAVING COUNT(*) < ?7`,
    )
      .bind(
        id,
        userId,
        body.name,
        body.isEnabled ? 1 : 0,
        JSON.stringify(body.conditions),
        JSON.stringify(body.actions),
        AUTOMATION_LIMITS.maxAutomations,
      )
      .run();
    if (inserted.meta.changes === 0) return c.json({ error: 'automation_limit' }, 422);

    const a = schema.transactionAutomations;
    const [row] = await db.select().from(a).where(eq(a.id, id));
    return c.json(toDto(row!), 201);
  })
  /**
   * Partial. Sending conditions or actions, or enabling, checks the ids again and clears the reason it was paused;
   * a rename or a switch off leaves that reason as it is.
   */
  .patch('/transaction-automations/:id', validate('json', updateAutomationBody), async (c) => {
    const userId = c.get('userId');
    const db = getDb(c.env.DB);
    const a = schema.transactionAutomations;
    const [existing] = await db
      .select()
      .from(a)
      .where(and(eq(a.id, c.req.param('id')), eq(a.userId, userId)));
    if (!existing) return c.json(notFound, 404);

    const body = c.req.valid('json');
    const recheck = body.conditions !== undefined || body.actions !== undefined || body.isEnabled === true;
    if (recheck) {
      const stale = await staleReference(db, userId, {
        conditions: body.conditions ?? (JSON.parse(existing.conditions) as AutomationConditions),
        actions: body.actions ?? (JSON.parse(existing.actions) as AutomationAction[]),
      });
      if (stale) return c.json({ error: 'stale_reference', path: stale }, 422);
    }

    const [updated] = await db
      .update(a)
      .set({
        ...(body.name !== undefined && { name: body.name }),
        ...(body.isEnabled !== undefined && { isEnabled: body.isEnabled }),
        ...(body.conditions !== undefined && { conditions: JSON.stringify(body.conditions) }),
        ...(body.actions !== undefined && { actions: JSON.stringify(body.actions) }),
        ...(recheck && { pausedReason: null }),
        updatedAt: new Date(),
      })
      .where(and(eq(a.id, existing.id), eq(a.userId, userId)))
      .returning();
    return updated ? c.json(toDto(updated)) : c.json(notFound, 404);
  })
  /** The automation only; transactions it already changed stay as they are. */
  .delete('/transaction-automations/:id', async (c) => {
    const a = schema.transactionAutomations;
    const deleted = await getDb(c.env.DB)
      .delete(a)
      .where(and(eq(a.id, c.req.param('id')), eq(a.userId, c.get('userId'))))
      .returning({ id: a.id });
    return deleted.length ? c.body(null, 204) : c.json(notFound, 404);
  });
