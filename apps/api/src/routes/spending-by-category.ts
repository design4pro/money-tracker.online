import Big from 'big.js';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import {
  monthBounds,
  monthsEndingAt,
  type CategoryMonthlyDto,
  type CategorySpendingDto,
  type SpendingByCategoryDto,
} from '@mt/shared';
import { categoryMonthlyQuery, spendingByCategoryQuery } from '@mt/shared/category-spending';

import type { AppEnv } from '../env';
import { monthlyNet, rollUp, topRoots } from '../lib/category-spending';
import { getDb } from '../lib/db';
import { countedTransactions } from '../lib/stats';
import { validate } from '../lib/validation';

/** How many root categories the watchlist shows when the user has not chosen any. */
const TOP_CATEGORY_COUNT = 5;

const baseCurrency = async (db: ReturnType<typeof getDb>, userId: string) => {
  const [settings] = await db
    .select({ code: schema.userSettings.baseCurrencyCode })
    .from(schema.userSettings)
    .where(eq(schema.userSettings.userId, userId));
  return settings?.code ?? null;
};

export const spendingByCategoryRoute = new Hono<AppEnv>()
  .get('/analytics/spending-by-category', validate('query', spendingByCategoryQuery), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { month } = c.req.valid('query');
    const [previousMonth] = monthsEndingAt(month, 2) as [string, string];

    const [currencyCode, rows] = await Promise.all([
      baseCurrency(db, userId),
      countedTransactions(db, userId, monthBounds(previousMonth).start, monthBounds(month).end),
    ]);
    const net = monthlyNet(rows, [previousMonth, month]);
    const current = net.get(month)!;
    const previous = net.get(previousMonth)!;

    const zero = new Big(0);
    const categories: (CategorySpendingDto & { value: Big; previousValue: Big })[] = [
      ...new Set([...current.keys(), ...previous.keys()]),
    ]
      .map((categoryId) => {
        const value = current.get(categoryId) ?? zero;
        const previousValue = previous.get(categoryId) ?? zero;
        return { categoryId, amount: value.toFixed(), previousAmount: previousValue.toFixed(), value, previousValue };
      })
      .filter((row) => row.value.gt(0) || row.previousValue.gt(0))
      .sort((a, b) => b.value.cmp(a.value) || b.previousValue.cmp(a.previousValue));

    const body: SpendingByCategoryDto = {
      month,
      previousMonth,
      currencyCode,
      total: categories.reduce((sum, row) => sum.plus(row.value), zero).toFixed(),
      previousTotal: categories.reduce((sum, row) => sum.plus(row.previousValue), zero).toFixed(),
      categories: categories.map(({ categoryId, amount, previousAmount }) => ({ categoryId, amount, previousAmount })),
    };
    return c.json(body);
  })
  .get('/analytics/spending-by-category/monthly', validate('query', categoryMonthlyQuery), async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { month, months, categoryIds } = c.req.valid('query');
    const window = monthsEndingAt(month, months);

    const [currencyCode, rows, categories] = await Promise.all([
      baseCurrency(db, userId),
      countedTransactions(db, userId, monthBounds(window[0]!).start, monthBounds(month).end),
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
    const net = monthlyNet(rows, window);

    // A stale or foreign id is dropped, so a preference that outlives its category cannot break the dashboard.
    const known = new Set(categories.map((category) => category.id));
    const watched = categoryIds
      ? categoryIds.filter((id) => known.has(id))
      : topRoots(net, categories, TOP_CATEGORY_COUNT);
    const perMonth = window.map((m) => rollUp(net.get(m)!, categories, watched));

    const body: CategoryMonthlyDto = {
      months: window,
      currencyCode,
      selection: categoryIds ? 'chosen' : 'top',
      categories: watched.map((categoryId) => ({
        categoryId,
        series: window.map((m, i) => ({ month: m, amount: perMonth[i]!.get(categoryId)!.toFixed() })),
      })),
    };
    return c.json(body);
  });
