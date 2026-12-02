import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/d1';

import { schema, seedDefaultCategories } from '@mt/db';

import type { EmailSender } from './email';

export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
}

export interface AuthConfig {
  db: D1Database;
  /** Signs and encrypts cookies and tokens: at least 32 random characters, a Worker secret. */
  secret: string;
  /** Public origin of the API, for example `https://api.money-tracker.online`. */
  baseURL: string;
  /** Origins of the web app that may call the API with credentials. */
  trustedOrigins?: string[];
  /**
   * Delivers verification and password reset emails. Without it those features are off and signing up needs no
   * verification, so a deployment without an email provider still works.
   */
  email?: EmailSender;
  /** A provider is offered only when its credentials are set. */
  google?: OAuthCredentials;
  github?: OAuthCredentials;
  /** Keeps work alive after the response (the Worker's `waitUntil`); mail is never awaited in the request. */
  waitUntil?: (promise: Promise<unknown>) => void;
}

/** Where the verification link lands; the sign-in page turns `verified=1` into a confirmation banner. */
export const EMAIL_VERIFIED_CALLBACK = '/login?verified=1';

/** Points the link's post-verification redirect at the sign-in page, whichever flow requested the mail. */
function withVerifiedCallback(link: string): string {
  const url = new URL(link);
  url.searchParams.set('callbackURL', EMAIL_VERIFIED_CALLBACK);
  return url.toString();
}

/** What the sign-in screen may offer, derived from the same config that drives Better Auth. */
export function authFeatures(config: Pick<AuthConfig, 'email' | 'google' | 'github'>) {
  return { emailVerification: Boolean(config.email), google: Boolean(config.google), github: Boolean(config.github) };
}

/**
 * Builds the Better Auth instance for one request. D1 is a binding of the request's environment, so the instance
 * is created per request (it is cheap) instead of once at module load.
 */
export function createAuth(config: AuthConfig) {
  const { email } = config;
  // Awaiting the provider would make the response time reveal whether an address exists.
  const deliver = (message: { to: string; subject: string; text: string }) => {
    if (!email) return;
    const sending = email.send(message).catch((error: unknown) => {
      console.error('email delivery failed', error instanceof Error ? error.message : 'unknown error');
    });
    config.waitUntil?.(sending);
  };

  return betterAuth({
    database: drizzleAdapter(drizzle(config.db, { schema }), { provider: 'sqlite', schema }),
    secret: config.secret,
    baseURL: config.baseURL,
    trustedOrigins: config.trustedOrigins,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: Boolean(email),
      ...(email && {
        sendResetPassword: async ({ user, url }) =>
          deliver({ to: user.email, subject: 'Reset your password', text: `Reset your password: ${url}` }),
      }),
    },
    ...(email && {
      emailVerification: {
        sendOnSignUp: true,
        sendOnSignIn: true,
        sendVerificationEmail: async ({ user, url }) =>
          deliver({
            to: user.email,
            subject: 'Verify your email address',
            text: `Verify your email: ${withVerifiedCallback(url)}`,
          }),
      },
    }),
    socialProviders: {
      ...(config.google && { google: config.google }),
      ...(config.github && { github: config.github }),
    },
    databaseHooks: {
      user: { create: { after: async (user) => seedDefaultCategories(config.db, user.id) } },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
