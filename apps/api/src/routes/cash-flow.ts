import Big from 'big.js';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import {
  CASH_FLOW_CAP,
  cashFlowQuery,
  previousRange,
  reportBuckets,
  reportRangeProblem,
  savingsRate,
  type CashFlowDto,
  type ReportRange,
} from '@mt/shared';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { countedTransactions, type CountedRow } from '../lib/stats';
import { validate } from '../lib/validation';

interface Flow {
  income: Big;
  expense: Big;
}

const noFlow = (): Flow => ({ income: new Big(0), expense: new Big(0) });

/** Income and expense per UTC day, so that summing a bucket walks the days, not every row. */
function flowByDay(rows: CountedRow[]) {
  const days = new Map<string, Flow>();
  for (const row of rows) {
    const day = row.time.toISOString().slice(0, 10);
    const flow = days.get(day) ?? noFlow();
    flow[row.type] = flow[row.type].plus(row.refAmount);
    days.set(day, flow);
  }
  return days;
}

/** The figures of the days from `from` to `to`, both included. */
function sumRange(days: Map<string, Flow>, { from, to }: ReportRange) {
  let { income, expense } = noFlow();
  for (const [day, flow] of days) {
    if (day < from || day > to) continue;
    income = income.plus(flow.income);
    expense = expense.plus(flow.expense);
  }
  const net = income.minus(expense);
  const amounts = { income: income.toFixed(), expense: expense.toFixed(), net: net.toFixed() };
  return { amounts, totals: { ...amounts, savingsRate: savingsRate(income, net) } };
}

/** Income, expense and net of each bucket of a report range, and of the whole range and the one before it. */
export const cashFlowRoute = new Hono<AppEnv>().get(
  '/analytics/cash-flow',
  validate('query', cashFlowQuery),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const { from, to, granularity, accountIds } = c.req.valid('query');
    const problem = reportRangeProblem({ from, to }, granularity, CASH_FLOW_CAP);
    if (problem) {
      return c.json({ error: 'validation_error', issues: [{ path: ['granularity'], message: problem }] }, 422);
    }
    const previous = previousRange({ from, to });

    // The previous range ends the day before `from`, so one read covers both.
    const [settings, counted] = await Promise.all([
      db
        .select({ code: schema.userSettings.baseCurrencyCode })
        .from(schema.userSettings)
        .where(eq(schema.userSettings.userId, userId)),
      countedTransactions(db, userId, { from: previous.from, to }, accountIds),
    ]);
    const days = flowByDay(counted);

    const body: CashFlowDto = {
      from,
      to,
      granularity,
      currencyCode: settings[0]?.code ?? null,
      periods: reportBuckets({ from, to }, granularity).map(({ periodStart, periodEnd }) => ({
        periodStart,
        periodEnd,
        ...sumRange(days, { from: periodStart, to: periodEnd }).amounts,
      })),
      totals: sumRange(days, { from, to }).totals,
      previousFrom: previous.from,
      previousTo: previous.to,
      previousTotals: sumRange(days, previous).totals,
    };
    return c.json(body);
  },
);
