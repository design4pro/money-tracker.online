import { eq } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import { buildMoneyFlow, moneyFlowQuery, type MoneyFlowDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { countedTransactions } from '../lib/stats';
import { validate } from '../lib/validation';

/** Where the income of a report range went, from its sources through root categories to what was saved. */
export const moneyFlowRoute = new Hono<AppEnv>().get(
  '/analytics/money-flow',
  validate('query', moneyFlowQuery),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { from, to, accountIds } = c.req.valid('query');

    const [settings, rows, categories] = await Promise.all([
      db
        .select({ code: schema.userSettings.baseCurrencyCode })
        .from(schema.userSettings)
        .where(eq(schema.userSettings.userId, userId)),
      countedTransactions(db, userId, { from, to }, accountIds),
      db
        .select({
          id: schema.categories.id,
          parentId: schema.categories.parentId,
          name: schema.categories.name,
          type: schema.categories.type,
        })
        .from(schema.categories)
        .where(eq(schema.categories.userId, userId)),
    ]);

    const body: MoneyFlowDto = {
      from,
      to,
      currencyCode: settings[0]?.code ?? null,
      ...buildMoneyFlow(rows, categories),
    };
    return c.json(body);
  },
);
