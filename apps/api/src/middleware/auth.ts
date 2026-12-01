import { createMiddleware } from 'hono/factory';

import { createAuth } from '@mt/auth';

import type { AppEnv, Bindings } from '../env';

export function authFor(env: Bindings) {
  return createAuth({
    db: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BASE_URL,
    trustedOrigins: trustedOrigins(env),
  });
}

export function trustedOrigins(env: Bindings): string[] {
  return (env.TRUSTED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/** Resolves the Better Auth session from the cookie and exposes the user id; 401 without a session. */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const session = await authFor(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: 'unauthorized' }, 401);
  c.set('userId', session.user.id);
  await next();
});
