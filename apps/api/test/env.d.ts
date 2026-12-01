declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    LEDGER: DurableObjectNamespace<import('../src/ledger-do').LedgerDO>;
    BETTER_AUTH_SECRET: string;
    BASE_URL: string;
    TRUSTED_ORIGINS: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
