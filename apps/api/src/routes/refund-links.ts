import { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { readRefundLinks } from '../lib/refund-reads';
import { recommendRefundCounterparts } from '../lib/refund-recommendations';
import { moneyString, validate } from '../lib/validation';

const createBody = z.object({
  originalId: z.string().min(1),
  refundId: z.string().min(1),
  /** The share of the refund, in its currency; left out or null links the whole refund. */
  amount: moneyString.nullish(),
});

const recommendationsQuery = z.object({
  transactionId: z.string().min(1),
  /** What the transaction is in the link looked for: the refund, or the original it gives money back to. */
  role: z.enum(['refund', 'original']),
});

export const refundLinksRoute = new Hono<AppEnv>()
  /** The refund links on either side of a transaction. */
  .get('/transactions/:id/refund-links', async (c) => {
    return c.json(await readRefundLinks(getDb(c.env.DB), c.get('userId'), c.req.param('id')));
  })
  .get('/refund-links/recommendations', validate('query', recommendationsQuery), async (c) => {
    const { transactionId, role } = c.req.valid('query');
    return c.json(await recommendRefundCounterparts(getDb(c.env.DB), c.get('userId'), transactionId, role));
  })
  .post('/refund-links', validate('json', createBody), async (c) => {
    return c.json(await c.env.LEDGER.getByName(c.get('userId')).linkRefund(c.req.valid('json')), 201);
  })
  .delete('/refund-links/:id', async (c) => {
    await c.env.LEDGER.getByName(c.get('userId')).unlinkRefund(c.req.param('id'));
    return c.body(null, 204);
  });
