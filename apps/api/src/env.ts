import type { LedgerDO } from './ledger-do';

export interface Env {
  DB: D1Database;
  /** One Durable Object per user (`LEDGER.getByName(userId)`) serializes all ledger writes of that user. */
  LEDGER: DurableObjectNamespace<LedgerDO>;
}
