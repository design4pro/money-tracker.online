// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).
import { and, asc, eq, sql } from 'drizzle-orm';

import { schema } from '@mt/db';
import type { AutomationPause, AutomationRule, AutomationRun, ExistingRefs } from '@mt/ledger';
import { automationActionsSchema, automationConditionsSchema, type AutomationPausedReason } from '@mt/shared';

import type { Db } from './db';

/** The enabled automations of a user in run order, with which of the ids they name still exist. */
export interface AutomationSet {
  rules: AutomationRule[];
  exists: ExistingRefs;
}

/** The ids of `table` among `ids` that belong to the user; the ids travel as one JSON parameter. */
async function existing(
  db: Db,
  userId: string,
  table: typeof schema.categories | typeof schema.tags | typeof schema.payees | typeof schema.accounts,
  ids: ReadonlySet<string>,
): Promise<Set<string>> {
  if (ids.size === 0) return new Set();
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.userId, userId), sql`${table.id} IN (SELECT value FROM json_each(${JSON.stringify([...ids])}))`));
  return new Set(rows.map((row) => row.id));
}

/**
 * Reads the user's enabled automations by `position`, then `id`. A stored body that no longer passes the schema is
 * logged and left out, so one bad row cannot stop the others. Returns null when there is nothing to run.
 */
export async function loadAutomations(db: Db, userId: string): Promise<AutomationSet | null> {
  const a = schema.transactionAutomations;
  const stored = await db
    .select({ id: a.id, position: a.position, conditions: a.conditions, actions: a.actions })
    .from(a)
    .where(and(eq(a.userId, userId), eq(a.isEnabled, true)))
    .orderBy(asc(a.position), asc(a.id));

  const rules: AutomationRule[] = [];
  for (const row of stored) {
    try {
      rules.push({
        id: row.id,
        position: row.position,
        conditions: automationConditionsSchema.parse(JSON.parse(row.conditions)),
        actions: automationActionsSchema.parse(JSON.parse(row.actions)),
      });
    } catch (error) {
      console.error(`automation ${row.id} skipped: its stored body is not valid`, error);
    }
  }
  if (rules.length === 0) return null;

  const named = { category: new Set<string>(), tag: new Set<string>(), payee: new Set<string>(), account: new Set<string>() };
  for (const rule of rules) {
    for (const item of rule.conditions.items) {
      if (item.field === 'payee') item.value.forEach((id) => named.payee.add(id));
      if (item.field === 'account') item.value.forEach((id) => named.account.add(id));
    }
    for (const action of rule.actions) {
      if (action.type === 'set_category') named.category.add(action.categoryId);
      if (action.type === 'add_tags') action.tagIds.forEach((id) => named.tag.add(id));
      if (action.type === 'set_payee') named.payee.add(action.payeeId);
    }
  }
  const [categories, tags, payees, accounts] = await Promise.all([
    existing(db, userId, schema.categories, named.category),
    existing(db, userId, schema.tags, named.tag),
    existing(db, userId, schema.payees, named.payee),
    existing(db, userId, schema.accounts, named.account),
  ]);
  return { rules, exists: { categories, tags, payees, accounts } };
}

/**
 * One batch for a finished write: pauses the automations that named something deleted and adds each firing to the
 * `match_count` of its automation. It runs after the rows are saved and never moves money, so a failure is logged
 * and left; failing the request would make the client save the same rows twice.
 */
export async function settleAutomations(d1: D1Database, userId: string, runs: readonly AutomationRun[]): Promise<void> {
  const fired = new Map<string, number>();
  const pauses = new Map<string, AutomationPause>();
  for (const run of runs) {
    if (run.firedId !== null) fired.set(run.firedId, (fired.get(run.firedId) ?? 0) + 1);
    for (const pause of run.pauses) pauses.set(pause.automationId, pause);
  }
  const now = new Date();
  const statements = [
    ...[...pauses.values()].map((pause) => {
      const reason: AutomationPausedReason = {
        kind: 'missing_reference',
        refType: pause.refType,
        refId: pause.refId,
        label: '',
        at: now.toISOString(),
      };
      return d1
        .prepare(
          `UPDATE transaction_automations
           SET is_enabled = 0, paused_reason = ?, updated_at = unixepoch('subsec') * 1000
           WHERE id = ? AND user_id = ? AND is_enabled = 1`,
        )
        .bind(JSON.stringify(reason), pause.automationId, userId);
    }),
    ...[...fired].map(([id, times]) =>
      d1
        .prepare(
          `UPDATE transaction_automations SET match_count = match_count + ?, last_matched_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .bind(times, now.getTime(), id, userId),
    ),
  ];
  if (statements.length === 0) return;
  try {
    await d1.batch(statements);
  } catch (error) {
    console.error('automation counters were not saved', error);
  }
}
