declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    LEDGER: DurableObjectNamespace<import('../src/ledger-do').LedgerDO>;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
