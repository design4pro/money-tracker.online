import { createMiddleware } from 'hono/factory';

import { authFeatures, createAuth, isDemoUser, senderFromEnv, type AuthConfig } from '@mt/auth';

import type { AppEnv, Bindings } from '../env';
import { demoEnabled, logDemo } from '../lib/demo';

/** Providers and email exist only when their secrets are set, so a deployment without them still works. */
function featureConfig(env: Bindings): Pick<AuthConfig, 'email' | 'google' | 'github'> {
  const oauth = (id?: string, secret?: string) => (id && secret ? { clientId: id, clientSecret: secret } : undefined);
  return {
    email: senderFromEnv(env),
    google: oauth(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET),
    github: oauth(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET),
  };
}

export function authFor(env: Bindings, waitUntil?: AuthConfig['waitUntil']) {
  return createAuth({
    db: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BASE_URL,
    trustedOrigins: trustedOrigins(env),
    waitUntil,
    demo: {
      remove: (user) =>
        env.LEDGER.getByName(user.id)
          .deleteAccount(user.email)
          .then(() => logDemo('removed', user.id)),
      refused: (userId) => logDemo('refused', userId),
      removeFailed: (userId, error) => console.error('demo removal failed', userId, error),
    },
    ...featureConfig(env),
  });
}

/** What the sign-in screen may offer. */
export const authFeaturesFor = (env: Bindings) => ({ ...authFeatures(featureConfig(env)), demo: demoEnabled(env) });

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
  c.set('isDemo', isDemoUser(session.user));
  await next();
});

/**
 * Refuses a demo account with 403 `demo_restricted`; use it after `requireSession` on every route that ties an account
 * to a person or a service: restoring a backup, deleting the account by email and, where they mount, MCP OAuth,
 * sharing and billing. Better Auth's own endpoints are guarded by the hook in `@mt/auth`.
 */
export const refuseDemo = createMiddleware<AppEnv>(async (c, next) => {
  // Fails closed: without `requireSession` before it `isDemo` is unset, which is not `false`, so the request is refused.
  if (c.get('isDemo') === false) return next();
  logDemo('refused', c.get('userId'));
  return c.json({ error: 'demo_restricted' }, 403);
});
