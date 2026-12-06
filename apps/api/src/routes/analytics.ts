import Big from 'big.js';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import { schema } from '@mt/db';
import { MONTH_PATTERN, monthBounds, type MonthFlowDto, type OverviewDto } from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { dailyNetWorth, netWorthAt } from '../lib/net-worth';
import { countedTransactions } from '../lib/stats';
import { validate } from '../lib/validation';

const MAX_TREND_MONTHS = 24;

const query = z.object({
  month: z
    .string()
    .regex(MONTH_PATTERN, 'must be YYYY-MM')
    .default(() => new Date().toISOString().slice(0, 7)),
  months: z.coerce.number().int().min(1).max(MAX_TREND_MONTHS).default(6),
});

/** `YYYY-MM` of the time, in UTC like the month boundaries. */
const monthOf = (time: Date) => time.toISOString().slice(0, 7);

/** The `count` months ending at `month`, oldest first. */
function monthsEndingAt(month: string, count: number): string[] {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const index = year * 12 + (mon - 1) - (count - 1 - i);
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

export const analyticsRoute = new Hono<AppEnv>().get('/analytics/overview', validate('query', query), async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get('userId');
  const { month, months } = c.req.valid('query');
  const trendMonths = monthsEndingAt(month, months);
  const start = monthBounds(trendMonths[0]!).start;
  const end = monthBounds(month).end;

  const [settings, accounts, rows, history] = await Promise.all([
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
        refInitialBalance: schema.accounts.refInitialBalance,
        refCreditLimit: schema.accounts.refCreditLimit,
        createdAt: schema.accounts.createdAt,
      })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.userId, userId), eq(schema.accounts.excludeFromStats, false))),
    countedTransactions(db, userId, start, end),
    db
      .select({ accountId: schema.balances.accountId, date: schema.balances.date, amount: schema.balances.amount })
      .from(schema.balances)
      .innerJoin(schema.accounts, eq(schema.accounts.id, schema.balances.accountId))
      .where(and(eq(schema.accounts.userId, userId), eq(schema.accounts.excludeFromStats, false))),
  ]);
  // The last day of each trend month, to read the balance history at; a month still running ends today.
  const today = new Date().toISOString().slice(0, 10);
  const monthEnds = trendMonths.map((m) => {
    const lastDay = new Date(monthBounds(m).end.getTime() - 1).toISOString().slice(0, 10);
    return lastDay < today ? lastDay : today;
  });
  const subtractCreditLimits = settings[0]?.subtractCreditLimits ?? false;
  const worth = netWorthAt(accounts, history, monthEnds, subtractCreditLimits);

  const flow = new Map<string, { income: Big; expense: Big }>(
    trendMonths.map((m) => [m, { income: new Big(0), expense: new Big(0) }]),
  );
  const byCategory = new Map<string | null, Big>();
  for (const row of rows) {
    const bucket = flow.get(monthOf(row.time))!;
    const amount = new Big(row.refAmount);
    if (row.type === 'income') bucket.income = bucket.income.plus(amount);
    else bucket.expense = bucket.expense.plus(amount);
    // Income only offsets spending as a refund in a category; income without a category (a salary) is not one.
    const refundWithoutCategory = row.type === 'income' && row.categoryId === null;
    if (monthOf(row.time) === month && !refundWithoutCategory) {
      const signed = row.type === 'expense' ? amount : amount.times(-1);
      byCategory.set(row.categoryId, (byCategory.get(row.categoryId) ?? new Big(0)).plus(signed));
    }
  }

  const toDto = (m: string): MonthFlowDto => {
    const { income, expense } = flow.get(m)!;
    return { month: m, income: income.toFixed(), expense: expense.toFixed(), net: income.minus(expense).toFixed() };
  };
  const body: OverviewDto = {
    month,
    currencyCode: settings[0]?.code ?? null,
    netWorth: dailyNetWorth(accounts, history, today, today, subtractCreditLimits).days[0]!.balance,
    totals: toDto(month),
    byCategory: [...byCategory]
      .filter(([, amount]) => amount.gt(0))
      .sort((a, b) => b[1].cmp(a[1]))
      .map(([categoryId, amount]) => ({ categoryId, amount: amount.toFixed() })),
    trend: trendMonths.map(toDto),
    netWorthTrend: trendMonths.map((m, i) => ({ month: m, netWorth: worth[i]! })),
  };
  return c.json(body);
});
