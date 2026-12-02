import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/d1';

import { schema, seedDefaultCategories } from '@mt/db';

export interface AuthConfig {
  db: D1Database;
  /** Signs and encrypts cookies and tokens: at least 32 random characters, a Worker secret. */
  secret: string;
  /** Public origin of the API, for example `https://api.money-tracker.online`. */
  baseURL: string;
  /** Origins of the web app that may call the API with credentials. */
  trustedOrigins?: string[];
}

/**
 * Builds the Better Auth instance for one request. D1 is a binding of the request's environment, so the instance
 * is created per request (it is cheap) instead of once at module load.
 */
export function createAuth(config: AuthConfig) {
  return betterAuth({
    database: drizzleAdapter(drizzle(config.db, { schema }), { provider: 'sqlite', schema }),
    secret: config.secret,
    baseURL: config.baseURL,
    trustedOrigins: config.trustedOrigins,
    emailAndPassword: { enabled: true },
    databaseHooks: {
      user: { create: { after: async (user) => seedDefaultCategories(config.db, user.id) } },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
