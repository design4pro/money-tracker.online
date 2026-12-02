import Big from 'big.js';
import { and, eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { splitsByTransaction } from '../lib/splits';
import { moneyString, validate } from '../lib/validation';

const MAX_SPLITS = 20;

const splitBody = z.object({
  categoryId: z.string().min(1).nullish(),
  amount: moneyString.refine((value) => new Big(value).gt(0), { message: 'must be greater than zero' }),
  note: z.string().max(2048).nullish(),
});

/** An empty list removes the splits; otherwise at least two are needed to divide anything. */
const setSplitsBody = z.object({
  splits: z
    .array(splitBody)
    .max(MAX_SPLITS)
    .refine((list) => list.length !== 1, { message: 'a split needs at least two parts' }),
});

export const splitsRoute = new Hono<AppEnv>()
  /**
   * Replaces the splits of a transaction as a whole. Their amounts must add up to the amount of the transaction;
   * transfers cannot be split.
   */
  .put('/transactions/:id/splits', validate('json', setSplitsBody), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const transactionId = c.req.param('id');
    const { splits } = c.req.valid('json');

    const [transaction] = await db
      .select({ amount: schema.transactions.amount, transferId: schema.transactions.transferId })
      .from(schema.transactions)
      .where(and(eq(schema.transactions.id, transactionId), eq(schema.transactions.userId, userId)));
    if (!transaction) return c.json({ error: 'NotFoundError' }, 404);
    if (transaction.transferId) return c.json({ error: 'transfer_not_splittable' }, 422);

    if (splits.length) {
      const total = splits.reduce((sum, split) => sum.plus(split.amount), new Big(0));
      if (!total.eq(transaction.amount))
        return c.json({ error: 'splits_total_mismatch', expected: transaction.amount, actual: total.toFixed() }, 422);

      const categoryIds = [...new Set(splits.flatMap((split) => (split.categoryId ? [split.categoryId] : [])))];
      if (categoryIds.length) {
        const owned = await db
          .select({ id: schema.categories.id })
          .from(schema.categories)
          .where(and(eq(schema.categories.userId, userId), inArray(schema.categories.id, categoryIds)));
        if (owned.length !== categoryIds.length)
          return c.json({ error: 'NotFoundError', message: 'unknown category' }, 404);
      }
    }

    await db.batch([
      db.delete(schema.transactionSplits).where(eq(schema.transactionSplits.transactionId, transactionId)),
      ...splits.map((split, position) =>
        db.insert(schema.transactionSplits).values({
          userId,
          transactionId,
          categoryId: split.categoryId ?? null,
          amount: split.amount,
          note: split.note ?? null,
          position,
        }),
      ),
    ]);
    return c.json({ splits: (await splitsByTransaction(db, [transactionId])).get(transactionId) ?? [] });
  });
