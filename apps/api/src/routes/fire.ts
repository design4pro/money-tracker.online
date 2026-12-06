import Big from 'big.js';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import { monthBounds } from '@mt/shared';
import { buildFirePlan, fireSeedMonths, resolveFireAssumptions, type FireDto } from '@mt/shared/fire';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { accountsWorthOn } from '../lib/net-worth';
import { getPreferences } from '../lib/preferences';
import { countedTransactions } from '../lib/stats';

/**
 * The FIRE plan (ADR-0006): Saved is the net worth at the end of today, the own funds of the accounts counted in
 * statistics, split into the accounts above zero (assets, which grow in the projection) and those below (liabilities,
 * which stay). Spending and the monthly contribution are averaged from the statistics of the 12 complete months
 * before the current one. Read-only: the `fire` preference changes the projection, never a balance.
 */
export const fireRoute = new Hono<AppEnv>().get('/analytics/fire', async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get('userId');
  const today = new Date().toISOString().slice(0, 10);
  const seed = fireSeedMonths(today);
  const counted = and(eq(schema.accounts.userId, userId), eq(schema.accounts.excludeFromStats, false));

  const [settings, accounts, balances, rows, preferences] = await Promise.all([
    db
      .select({ subtractCreditLimits: schema.userSettings.includeCreditLimitInStats })
      .from(schema.userSettings)
      .where(eq(schema.userSettings.userId, userId)),
    db
      .select({
        id: schema.accounts.id,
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
      .where(counted),
    countedTransactions(db, userId, monthBounds(seed[0]!).start, monthBounds(seed.at(-1)!).end),
    getPreferences(db, userId),
  ]);

  let assets = new Big(0);
  let liabilities = new Big(0);
  for (const { worth } of accountsWorthOn(accounts, balances, today, settings[0]?.subtractCreditLimits ?? false)) {
    const own = new Big(worth);
    if (own.gt(0)) assets = assets.plus(own);
    else liabilities = liabilities.minus(own);
  }

  const flow = new Map(seed.map((month) => [month, { income: new Big(0), expense: new Big(0) }]));
  for (const row of rows) {
    const bucket = flow.get(row.time.toISOString().slice(0, 7));
    if (!bucket) continue;
    if (row.type === 'income') bucket.income = bucket.income.plus(row.refAmount);
    else bucket.expense = bucket.expense.plus(row.refAmount);
  }

  const body: FireDto = buildFirePlan({
    assets: assets.toFixed(),
    liabilities: liabilities.toFixed(),
    months: [...flow].map(([month, { income, expense }]) => ({
      month,
      income: income.toFixed(),
      expense: expense.toFixed(),
    })),
    assumptions: resolveFireAssumptions(preferences.fire),
    today,
  });
  return c.json(body);
});
