import { count, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { InvalidBackupError, restoreStatements } from '../lib/restore';
import { exportUserData } from '../lib/user-data';
import { validate } from '../lib/validation';

const deleteBody = z.object({ confirmEmail: z.string().min(1) });

export const accountDataRoute = new Hono<AppEnv>()
  /** A full copy of the user's data as JSON: the backup to download before deleting the account. */
  .get('/export/backup.json', async (c) => {
    const backup = await exportUserData(getDb(c.env.DB), c.get('userId'));
    return c.body(JSON.stringify(backup), 200, {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="money-tracker-backup-${backup.exportedAt.slice(0, 10)}.json"`,
    });
  })
  /**
   * Permanently deletes the user and all their data. The request must repeat the account's email, so a stray
   * request cannot do it; the session ends with the user.
   */
  .post('/account/delete', validate('json', deleteBody), async (c) => {
    const userId = c.get('userId');
    const [row] = await getDb(c.env.DB)
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, userId));
    if (!row) return c.json({ error: 'NotFoundError' }, 404);
    if (c.req.valid('json').confirmEmail.trim().toLowerCase() !== row.email.toLowerCase()) {
      return c.json({ error: 'email_mismatch' }, 422);
    }
    await c.env.LEDGER.getByName(userId).deleteAccount(row.email);
    return c.body(null, 204);
  })
  /**
   * Restores a backup (`GET /export/backup.json`) into an account that has no accounts and no transactions yet,
   * for example after signing up again. It is all or nothing; ids from the file are kept, so a backup whose rows
   * still exist elsewhere is refused.
   */
  .post('/import/backup', async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const [accounts, transactions] = await Promise.all([
      db.select({ n: count() }).from(schema.accounts).where(eq(schema.accounts.userId, userId)),
      db.select({ n: count() }).from(schema.transactions).where(eq(schema.transactions.userId, userId)),
    ]);
    if (accounts[0]!.n > 0 || transactions[0]!.n > 0) return c.json({ error: 'account_not_empty' }, 409);

    let statements;
    try {
      statements = restoreStatements(db, userId, await c.req.json());
    } catch (error) {
      if (error instanceof InvalidBackupError || error instanceof SyntaxError) {
        return c.json({ error: 'invalid_backup', message: error.message }, 422);
      }
      throw error;
    }
    try {
      await db.batch(statements);
    } catch (error) {
      const reason = String((error as { cause?: unknown })?.cause ?? error);
      if (/UNIQUE|PRIMARY KEY/.test(reason)) return c.json({ error: 'restore_conflict' }, 409);
      if (/NOT NULL|FOREIGN KEY|CHECK|constraint/i.test(reason)) return c.json({ error: 'invalid_backup' }, 422);
      throw error;
    }
    return c.json({ restored: true }, 201);
  });
