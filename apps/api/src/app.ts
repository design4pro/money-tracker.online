import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';

import type { HealthResponse } from '@mt/shared';

import type { AppEnv } from './env';
import { errorHandler } from './lib/errors';
import { handleOAuthCallback } from './lib/oauth-callback';
import { authFeaturesFor, authFor, requireSession, trustedOrigins } from './middleware/auth';
import { accountDataRoute } from './routes/account-data';
import { accountsRoute } from './routes/accounts';
import { analyticsRoute } from './routes/analytics';
import { balanceHistoryRoute } from './routes/balance-history';
import { budgetRoute } from './routes/budget';
import { cashFlowRoute } from './routes/cash-flow';
import { categoriesRoute } from './routes/categories';
import { currenciesRoute } from './routes/currencies';
import { demoRoute } from './routes/demo';
import { devSeedRoute } from './routes/dev-seed';
import { earliestDateRoute } from './routes/earliest-date';
import { fireRoute } from './routes/fire';
import { goalsRoute } from './routes/goals';
import { groupsRoute } from './routes/groups';
import { importExportRoute } from './routes/import-export';
import { moneyFlowRoute } from './routes/money-flow';
import { netWorthHistoryRoute } from './routes/net-worth-history';
import { occurrencesRoute } from './routes/occurrences';
import { payeesRoute } from './routes/payees';
import { pivotRoute } from './routes/pivot';
import { preferencesRoute } from './routes/preferences';
import { ratesRoute } from './routes/rates';
import { recurringRoute } from './routes/recurring';
import { refundLinksRoute } from './routes/refund-links';
import { spendingByCategoryRoute } from './routes/spending-by-category';
import { splitsRoute } from './routes/splits';
import { tagsRoute } from './routes/tags';
import { trackersRoute } from './routes/trackers';
import { transactionAutomationsRoute } from './routes/transaction-automations';
import { transactionTemplatesRoute } from './routes/transaction-templates';
import { transactionsRoute } from './routes/transactions';

export const app = new Hono<AppEnv>();

app.onError(errorHandler);

app.get('/health', (c) => {
  const body: HealthResponse = { status: 'ok', service: 'money-tracker-api' };
  return c.json(body);
});

// Cookies cross origins (web app -> API), so the allowed origins are explicit, never `*`.
app.use('/api/*', (c, next) =>
  cors({ origin: trustedOrigins(c.env), credentials: true, allowHeaders: ['content-type'] })(c, next),
);

// Better Auth owns everything under /api/auth. A callback waits on Google or GitHub, so it has a deadline.
const requestAuth = (c: Context<AppEnv>) => authFor(c.env, (promise) => c.executionCtx.waitUntil(promise));
app.on(['GET', 'POST'], '/api/auth/callback/*', (c) => handleOAuthCallback(c.req.raw, requestAuth(c), c.env.BASE_URL));
app.on(['GET', 'POST'], '/api/auth/*', (c) => requestAuth(c).handler(c.req.raw));
// Public: the sign-in screen needs it before there is a session.
app.get('/api/auth-features', (c) => c.json(authFeaturesFor(c.env)));
// Public: one click starts a demo account, so there is no session to require.
app.route('/api', demoRoute);

const api = new Hono<AppEnv>();
api.use('*', requireSession);
api.route('/', currenciesRoute);
api.route('/', preferencesRoute);
api.route('/', accountsRoute);
api.route('/', categoriesRoute);
api.route('/', transactionsRoute);
api.route('/', refundLinksRoute);
api.route('/', ratesRoute);
api.route('/', tagsRoute);
api.route('/', groupsRoute);
api.route('/', trackersRoute);
api.route('/', transactionAutomationsRoute);
api.route('/', transactionTemplatesRoute);
api.route('/', payeesRoute);
api.route('/', splitsRoute);
api.route('/', budgetRoute);
api.route('/', goalsRoute);
api.route('/', recurringRoute);
api.route('/', occurrencesRoute);
api.route('/', analyticsRoute);
api.route('/', cashFlowRoute);
api.route('/', pivotRoute);
api.route('/', earliestDateRoute);
api.route('/', moneyFlowRoute);
api.route('/', spendingByCategoryRoute);
api.route('/', balanceHistoryRoute);
api.route('/', netWorthHistoryRoute);
api.route('/', fireRoute);
api.route('/', importExportRoute);
api.route('/', accountDataRoute);
api.route('/', devSeedRoute);
app.route('/api', api);
