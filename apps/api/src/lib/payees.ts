import { asc, eq } from 'drizzle-orm';

import { schema } from '@mt/db';

import { pauseNaming } from './automations';
import { nameKey } from './csv-import';
import type { Db } from './db';

export interface PayeeRef {
  id: string;
  name: string;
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
 * The user's payee that a name stands for, matched as CSV import matches it: by its own name first, then by an alias.
 * Compared here because SQLite folds the case of ASCII letters only.
 */
export async function findPayeeByName(db: Db, userId: string, name: string): Promise<PayeeRef | null> {
  const { payees, payeeAliases } = schema;
  const [named, aliased] = await Promise.all([
    db
      .select({ id: payees.id, name: payees.name })
      .from(payees)
      .where(eq(payees.userId, userId))
      .orderBy(asc(payees.createdAt), asc(payees.id)),
    db
      .select({ id: payees.id, name: payees.name, alias: payeeAliases.alias })
      .from(payeeAliases)
      .innerJoin(payees, eq(payeeAliases.payeeId, payees.id))
      .where(eq(payeeAliases.userId, userId))
      .orderBy(asc(payees.createdAt), asc(payees.id)),
  ]);
  const key = nameKey(name);
  const found = named.find((p) => nameKey(p.name) === key) ?? aliased.find((p) => nameKey(p.alias) === key);
  return found ? { id: found.id, name: found.name } : null;
}
