import { and, asc, eq } from 'drizzle-orm';

import { schema } from '@mt/db';

import { pauseNaming } from './automations';
import { nameKey } from './csv-import';
import type { Db } from './db';

export interface PayeeRef {
  id: string;
  name: string;
}

/** The payee with this id, when it is the user's. */
export async function findOwnPayee(db: Db, userId: string, id: string): Promise<PayeeRef | null> {
  const { payees } = schema;
  const [payee] = await db
    .select({ id: payees.id, name: payees.name })
    .from(payees)
    .where(and(eq(payees.id, id), eq(payees.userId, userId)));
  return payee ?? null;
}

/**
 * The statements that delete a payee, for one batch: the automations that name it are paused, and its aliases and its
 * place on transactions go with it (foreign keys).
 */
export function deletePayeeStatements(d1: D1Database, userId: string, payee: PayeeRef): D1PreparedStatement[] {
  return [
    pauseNaming(d1, userId, { refType: 'payee', refId: payee.id, label: payee.name }),
    d1.prepare('DELETE FROM payees WHERE id = ? AND user_id = ?').bind(payee.id, userId),
  ];
}

/** Puts a name on the user's ignored list; a name that is on it already is left as it is. */
export function ignoreNameStatement(d1: D1Database, userId: string, name: string): D1PreparedStatement {
  return d1
    .prepare(
      `INSERT INTO payee_ignored_names (user_id, name, normalized_name) VALUES (?, ?, ?)
       ON CONFLICT (user_id, normalized_name) DO NOTHING`,
    )
    .bind(userId, name, nameKey(name));
}

/**
 * Every spelling that stands for one of the user's payees, in the order that settles a clash: names before aliases, and
 * among either the older payee first.
 */
export async function listPayeeSpellings(db: Db, userId: string): Promise<(PayeeRef & { spelling: string })[]> {
  const { payees, payeeAliases } = schema;
  const [named, aliased] = await Promise.all([
    db
      .select({ id: payees.id, name: payees.name, spelling: payees.name })
      .from(payees)
      .where(eq(payees.userId, userId))
      .orderBy(asc(payees.createdAt), asc(payees.id)),
    db
      .select({ id: payees.id, name: payees.name, spelling: payeeAliases.alias })
      .from(payeeAliases)
      .innerJoin(payees, eq(payeeAliases.payeeId, payees.id))
      .where(and(eq(payeeAliases.userId, userId), eq(payees.userId, userId)))
      .orderBy(asc(payees.createdAt), asc(payees.id)),
  ]);
  return [...named, ...aliased];
}

/** The user's payee that a name stands for. Compared here because SQLite folds the case of ASCII letters only. */
export async function findPayeeByName(db: Db, userId: string, name: string): Promise<PayeeRef | null> {
  const key = nameKey(name);
  const found = (await listPayeeSpellings(db, userId)).find((p) => nameKey(p.spelling) === key);
  return found ? { id: found.id, name: found.name } : null;
}
