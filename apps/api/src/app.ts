import { Hono } from 'hono';
import { cors } from 'hono/cors';

import type { HealthResponse } from '@mt/shared';

import type { AppEnv } from './env';
import { errorHandler } from './lib/errors';
import { authFeaturesFor, authFor, requireSession, trustedOrigins } from './middleware/auth';
import { accountsRoute } from './routes/accounts';
import { categoriesRoute } from './routes/categories';
import { currenciesRoute } from './routes/currencies';
import { ratesRoute } from './routes/rates';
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

// Better Auth owns everything under /api/auth.
app.on(['GET', 'POST'], '/api/auth/*', (c) =>
  authFor(c.env, (promise) => c.executionCtx.waitUntil(promise)).handler(c.req.raw),
);
// Public: the sign-in screen needs it before there is a session.
app.get('/api/auth-features', (c) => c.json(authFeaturesFor(c.env)));

const api = new Hono<AppEnv>();
api.use('*', requireSession);
api.route('/', currenciesRoute);
api.route('/', accountsRoute);
api.route('/', categoriesRoute);
api.route('/', transactionsRoute);
api.route('/', ratesRoute);
app.route('/api', api);
