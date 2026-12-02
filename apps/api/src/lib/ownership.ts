import { and, eq } from 'drizzle-orm';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';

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
