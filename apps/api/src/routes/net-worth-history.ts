import Big from 'big.js';
import { and, eq, lte } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import {
  capReportRange,
  NET_WORTH_HISTORY_CAP,
  reportBuckets,
  reportRangeProblem,
  reportRangeQuery,
  wholePercentChange,
  type NetWorthHistoryDto,
} from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { netWorthSplitAt } from '../lib/net-worth';
import { validate } from '../lib/validation';

/**
 * Net worth at the end of each bucket of a report range that ends no later than today, over the accounts counted in
 * statistics, split into assets and liabilities. Read from the balance history, so each point is the balance history's
 * total of that day. A range of today alone answers today's split as its one point.
 */
export const netWorthHistoryRoute = new Hono<AppEnv>().get(
  '/analytics/net-worth-history',
  validate('query', reportRangeQuery),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { granularity, ...requested } = c.req.valid('query');
    const { from, to } = capReportRange(requested, new Date().toISOString().slice(0, 10));
    const problem = reportRangeProblem({ from, to }, granularity, NET_WORTH_HISTORY_CAP);
    if (problem) {
      return c.json({ error: 'validation_error', issues: [{ path: ['granularity'], message: problem }] }, 422);
    }
    const counted = and(eq(schema.accounts.userId, userId), eq(schema.accounts.excludeFromStats, false));

    const [settings, accounts, balances] = await Promise.all([
      db
        .select({
          code: schema.userSettings.baseCurrencyCode,
          subtractCreditLimits: schema.userSettings.includeCreditLimitInStats,
        })
        .from(schema.userSettings)
        .where(eq(schema.userSettings.userId, userId)),
      db
        .select({
          id: schema.accounts.id,
          category: schema.accounts.category,
          refInitialBalance: schema.accounts.refInitialBalance,
          refCreditLimit: schema.accounts.refCreditLimit,
          createdAt: schema.accounts.createdAt,
        })
        .from(schema.accounts)
        .where(counted),
      db
        .select({ accountId: schema.balances.accountId, date: schema.balances.date, amount: schema.balances.amount })
        .from(schema.balances)
        .innerJoin(schema.accounts, eq(schema.accounts.id, schema.balances.accountId))
        .where(and(counted, lte(schema.balances.date, to))),
    ]);

    const dates = reportBuckets({ from, to }, granularity).map((bucket) => bucket.periodEnd);
    const worth = netWorthSplitAt(accounts, balances, dates, settings[0]?.subtractCreditLimits ?? false);
    const first = new Big(worth[0]?.netWorth ?? 0);
    const last = new Big(worth.at(-1)?.netWorth ?? 0);

    const body: NetWorthHistoryDto = {
      from,
      to,
      granularity,
      currencyCode: settings[0]?.code ?? null,
      points: dates.map((date, i) => ({ date, ...worth[i]! })),
      change: last.minus(first).toFixed(),
      changePercent: wholePercentChange(last, first),
    };
    return c.json(body);
  },
);
