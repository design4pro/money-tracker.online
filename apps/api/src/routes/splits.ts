import Big from 'big.js';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';

import type { AppEnv } from '../env';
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
    const result = await c.env.LEDGER.getByName(c.get('userId')).setSplits(
      c.req.param('id'),
      c.req.valid('json').splits,
    );
    if (result.ok) return c.json({ splits: result.splits });
    const { ok: _ok, ...body } = result;
    return c.json(body, 422);
  });
