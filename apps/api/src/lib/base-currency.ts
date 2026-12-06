import { count, eq, inArray } from 'drizzle-orm';

import { schema } from '@mt/db';

import type { Db } from './db';
import { revalueUser } from './revalue';

export interface ChangeBaseCurrencyInput {
  baseCurrencyCode: string;
  /** Deletes every budget amount with the change; without it a change to another currency is refused while one exists. */
  clearBudgetAmounts?: boolean;
}

/**
 * The outcome is a result, not an error, because the cause of a failure does not survive the RPC boundary.
 * `revalue_failed` means the new base currency is saved and the values were not all converted.
 */
export type ChangeBaseCurrencyResult =
  | { ok: true; baseCurrencyCode: string; accounts: number; skipped: number }
  | { ok: false; error: 'base_currency_locked_by_budget'; count: number }
  | { ok: false; error: 'revalue_failed' };

/**
 * Writes the base currency and then revalues every account. Budget amounts are in the base currency and are never
 * converted, so a change to a different currency is refused while one exists, unless `clearBudgetAmounts` deletes
 * them together with the change. Saving the stored currency again is never refused and re-runs the revalue, which
 * finishes what a failed one left undone. Must run inside the user's ledger writer (`LedgerDO`).
 */
export async function changeBaseCurrency(
  db: Db,
  d1: D1Database,
  userId: string,
  { baseCurrencyCode, clearBudgetAmounts }: ChangeBaseCurrencyInput,
): Promise<ChangeBaseCurrencyResult> {
  const [previous] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, userId));
  const ownLines = db
    .select({ id: schema.budgetLines.id })
    .from(schema.budgetLines)
    .where(eq(schema.budgetLines.userId, userId));

  if (previous?.baseCurrencyCode !== baseCurrencyCode && !clearBudgetAmounts) {
    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(schema.budgetAssignments)
      .where(inArray(schema.budgetAssignments.lineId, ownLines));
    if (total > 0) return { ok: false, error: 'base_currency_locked_by_budget', count: total };
  }

  const save = db
    .insert(schema.userSettings)
    .values({ userId, baseCurrencyCode })
    .onConflictDoUpdate({ target: schema.userSettings.userId, set: { baseCurrencyCode } });
  if (clearBudgetAmounts) {
    await db.batch([
      db.delete(schema.budgetAssignments).where(inArray(schema.budgetAssignments.lineId, ownLines)),
      save,
    ]);
  } else {
    await save;
  }

  try {
    const { accounts, skipped } = await revalueUser(db, d1, userId);
    return { ok: true, baseCurrencyCode, accounts, skipped };
  } catch (error) {
    console.error('base currency revalue failed', error);
    return { ok: false, error: 'revalue_failed' };
  }
}
