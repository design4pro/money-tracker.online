import { createMiddleware } from 'hono/factory';

import { authFeatures, createAuth, senderFromEnv, type AuthConfig } from '@mt/auth';

import type { AppEnv, Bindings } from '../env';
import { demoEnabled } from '../lib/demo';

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
  await next();
});
