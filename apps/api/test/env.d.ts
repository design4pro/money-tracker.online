declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    LEDGER: DurableObjectNamespace<import('../src/ledger-do').LedgerDO>;
    BETTER_AUTH_SECRET: string;
    BASE_URL: string;
    TRUSTED_ORIGINS: string;
    DEMO_LIMITER: RateLimit;
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET_KEY?: string;
    DEMO_DAILY_LIMIT?: string;
    DEMO_ADDRESS_DAILY_LIMIT?: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
