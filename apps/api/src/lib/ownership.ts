import { and, eq, sql } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NotFoundError, ValidationError } from '@mt/ledger';

import type { Db } from './db';

/** A category id sent by a client must belong to the same user; foreign keys alone would accept anyone's. */
export async function assertOwnCategory(db: Db, userId: string, categoryId: string | null | undefined): Promise<void> {
  if (!categoryId) return;
  const c = schema.categories;
  const [row] = await db
    .select({ id: c.id })
    .from(c)
    .where(and(eq(c.id, categoryId), eq(c.userId, userId)));
  if (!row) throw new NotFoundError(`category ${categoryId}`);
}

/** A payee id sent by a client must belong to the same user. */
export async function assertOwnPayee(db: Db, userId: string, payeeId: string | null | undefined): Promise<void> {
  if (!payeeId) return;
  const p = schema.payees;
  const [row] = await db
    .select({ id: p.id })
    .from(p)
    .where(and(eq(p.id, payeeId), eq(p.userId, userId)));
  if (!row) throw new NotFoundError(`payee ${payeeId}`);
}

/**
 * Every tag id sent by a client must belong to the same user; one foreign or unknown id fails the lot. The ids travel
 * as one JSON parameter expanded with `json_each`, so a large import stays under D1's bound-parameter limit.
 */
export async function assertOwnTags(db: Db, userId: string, tagIds: readonly string[] | undefined): Promise<void> {
  const ids = [...new Set(tagIds ?? [])];
  if (ids.length === 0) return;
  const t = schema.tags;
  const owned = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.userId, userId), sql`${t.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`));
  if (owned.length !== ids.length) throw new NotFoundError('tag');
}

/** A currency code sent by a client must be in the currencies table. */
export async function assertKnownCurrency(db: Db, code: string | null | undefined): Promise<void> {
  if (!code) return;
  const c = schema.currencies;
  const [row] = await db.select({ code: c.code }).from(c).where(eq(c.code, code));
  if (!row) throw new ValidationError(`unknown currency ${code}`);
}

/** An account id sent by a client must belong to the same user. Returns its status, so a caller can refuse an archived one. */
export async function assertOwnAccount(db: Db, userId: string, accountId: string): Promise<'active' | 'archived'> {
  const a = schema.accounts;
  const [row] = await db
    .select({ status: a.status })
    .from(a)
    .where(and(eq(a.id, accountId), eq(a.userId, userId)));
  if (!row) throw new NotFoundError(`account ${accountId}`);
  return row.status;
}
