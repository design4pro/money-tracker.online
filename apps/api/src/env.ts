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
}

export interface Variables {
  userId: string;
}

export type AppEnv = { Bindings: Bindings; Variables: Variables };
