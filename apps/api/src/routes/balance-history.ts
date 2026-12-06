import Big from 'big.js';
import { and, eq, lte } from 'drizzle-orm';
import { Hono } from 'hono';

import { schema } from '@mt/db';
import { NotFoundError } from '@mt/ledger';
import type { BalanceHistoryDto } from '@mt/shared';
import { balanceHistoryQuery, resolveBalanceHistoryRange } from '@mt/shared/balance-history';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { dailyNetWorth } from '../lib/net-worth';
import { validate } from '../lib/validation';

/**
 * The base-currency balance at the end of each day of a range, for all accounts counted in statistics or for one
 * account of the user. Read-only: the `balances` rows already hold base-currency amounts.
 */
export const balanceHistoryRoute = new Hono<AppEnv>().get(
  '/analytics/balance-history',
  validate('query', balanceHistoryQuery),
  async (c) => {
    const db = getDb(c.env.DB);
    const userId = c.get('userId');
    const query = c.req.valid('query');
    const today = new Date().toISOString().slice(0, 10);
    const range = resolveBalanceHistoryRange(query, today);
    if (!range) {
      return c.json(
        { error: 'validation_error', issues: [{ path: ['from'], message: 'must not be after to, at most 366 days' }] },
        422,
      );
    }
    const { from, to } = range;
    const scope = query.accountId
      ? and(eq(schema.accounts.userId, userId), eq(schema.accounts.id, query.accountId))
      : and(eq(schema.accounts.userId, userId), eq(schema.accounts.excludeFromStats, false));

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
          refInitialBalance: schema.accounts.refInitialBalance,
          refCreditLimit: schema.accounts.refCreditLimit,
          createdAt: schema.accounts.createdAt,
        })
        .from(schema.accounts)
        .where(scope),
      db
        .select({ accountId: schema.balances.accountId, date: schema.balances.date, amount: schema.balances.amount })
        .from(schema.balances)
        .innerJoin(schema.accounts, eq(schema.accounts.id, schema.balances.accountId))
        .where(and(scope, lte(schema.balances.date, to))),
    ]);
    if (query.accountId && accounts.length === 0) throw new NotFoundError(`account ${query.accountId}`);

    const series = dailyNetWorth(accounts, balances, from, to, settings[0]?.subtractCreditLimits ?? false);
    const closing = series.days.at(-1)?.balance ?? series.opening;
    const body: BalanceHistoryDto = {
      from,
      to,
      accountId: query.accountId ?? null,
      currencyCode: settings[0]?.code ?? null,
      opening: series.opening,
      points: series.days,
      closing,
      change: new Big(closing).minus(series.opening).toFixed(),
    };
    return c.json(body);
  },
);
