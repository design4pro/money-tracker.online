import { eq } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import {
  PIVOT_CAP,
  pivotQuery,
  reportBuckets,
  reportRangeProblem,
  type PivotDto,
  type PivotRowDimension,
} from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb, type Db } from '../lib/db';
import { pivotTable, type PivotName } from '../lib/pivot';
import { countedTransactions } from '../lib/stats';
import { validate } from '../lib/validation';

/** The user's categories, payees or tags: what the rows are named after. */
function rowNames(db: Db, userId: string, dimension: PivotRowDimension): Promise<PivotName[]> {
  const { categories, payees, tags } = schema;
  if (dimension === 'payee') {
    return db.select({ id: payees.id, name: payees.name }).from(payees).where(eq(payees.userId, userId));
  }
  if (dimension === 'tag') {
    return db.select({ id: tags.id, name: tags.name, color: tags.color }).from(tags).where(eq(tags.userId, userId));
  }
  return db
    .select({
      id: categories.id,
      name: categories.name,
      color: categories.color,
      parentId: categories.parentId,
      type: categories.type,
    })
    .from(categories)
    .where(eq(categories.userId, userId));
}

/** Income or expenses by category, subcategory, payee or tag, for each week, month, quarter or year of a range. */
export const pivotRoute = new Hono<AppEnv>().get('/analytics/pivot', validate('query', pivotQuery), async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get('userId');
  const { from, to, granularity, rows: dimension, measure, accountIds } = c.req.valid('query');
  const problem = reportRangeProblem({ from, to }, granularity, PIVOT_CAP);
  if (problem) {
    return c.json({ error: 'validation_error', issues: [{ path: ['granularity'], message: problem }] }, 422);
  }

  const [settings, counted, names] = await Promise.all([
    db
      .select({ code: schema.userSettings.baseCurrencyCode })
      .from(schema.userSettings)
      .where(eq(schema.userSettings.userId, userId)),
    countedTransactions(db, userId, { from, to }, accountIds, { withTags: dimension === 'tag' }),
    rowNames(db, userId, dimension),
  ]);

  const columns = reportBuckets({ from, to }, granularity);
  const keyByDay = new Map<string, string>();
  const columnKeyOf = (time: Date) => {
    const day = time.toISOString().slice(0, 10);
    const key = keyByDay.get(day) ?? reportBuckets({ from: day, to: day }, granularity)[0]!.key;
    keyByDay.set(day, key);
    return key;
  };

  const body: PivotDto = {
    currencyCode: settings[0]?.code ?? null,
    columns,
    ...pivotTable(counted, columns, columnKeyOf, dimension, measure, names),
  };
  return c.json(body);
});
