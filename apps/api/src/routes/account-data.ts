import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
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
  });
