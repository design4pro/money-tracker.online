import type { LedgerDO } from './ledger-do';

export interface Bindings {
  DB: D1Database;
  /** One Durable Object per user (`LEDGER.getByName(userId)`) serializes all ledger writes of that user. */
  LEDGER: DurableObjectNamespace<LedgerDO>;
  /** Worker secret: at least 32 random characters. */
  BETTER_AUTH_SECRET: string;
  /** Public origin of this API. */
  BASE_URL: string;
  /** Comma-separated origins of the web app allowed to call the API with cookies. */
  TRUSTED_ORIGINS?: string;
  /** `true` in a local `.dev.vars` opens `POST /api/dev/sample-data`; it stays closed unless `BASE_URL` is local too. */
  ENABLE_DEV_SEED?: string;
  /** Per-IP limit on demo starts (Workers Rate Limiting). */
  DEMO_LIMITER: RateLimit;
  /** `true` opens `POST /api/demo`; anything else, or unset, keeps it closed (404). */
  DEMO_ENABLED?: string;
  /** Worker secrets of the Turnstile widget that guards a demo start. The demo stays closed unless both are set. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Overrides the cap of live demo accounts (500); a positive whole number. */
  DEMO_MAX_LIVE?: string;
  /** Override the demo starts per UTC day, in total (300) and per address (10); positive whole numbers. */
  DEMO_DAILY_LIMIT?: string;
  DEMO_ADDRESS_DAILY_LIMIT?: string;
  /** Optional Worker secrets. Email (Resend) and each OAuth provider switch on only when theirs are set. */
  RESEND_API_KEY?: string;
  /** Sender address on a domain verified in Resend, for example `money-tracker <no-reply@example.com>`. */
  EMAIL_FROM?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}

export interface Variables {
  userId: string;
  /** The session belongs to a demo account (`user.demo_expires_at` is set). */
  isDemo: boolean;
}

export type AppEnv = { Bindings: Bindings; Variables: Variables };
