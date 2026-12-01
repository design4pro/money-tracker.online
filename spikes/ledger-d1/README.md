# Spike: ledger on Cloudflare D1

Goal (Phase 0): check whether the upstream ledger invariant

    currentBalance = initialBalance + SUM(amount) of real rows   (real = not planned, not trashed)

can be kept on D1 with money stored as TEXT decimals (DECIMAL(36,18) precision, `big.js`).
Upstream code in `packages/backend/src/services/transactions` relies on Sequelize interactive
transactions and row locks (`FOR NO KEY UPDATE`); D1 has neither.

Run: `pnpm install --ignore-workspace && pnpm test` (Miniflare D1 via `@cloudflare/vitest-pool-workers`).

## What is implemented

`src/ledger.ts`: create, trash, restore, atomic two-leg transfer, invariant check.
Pattern: optimistic compare-and-set on `accounts.version`, then `db.batch([...])` where every
follow-up statement is guarded with `WHERE changes() = 1`. A lost race writes nothing; the caller retries.
The transfer's first CAS also asserts the version of the other account, so it cannot half-apply.

## Findings

1. **Correctness: works.** All 6 tests pass: exact 18-digit decimals, planned/trash/restore
   semantics, 50 concurrent writers lose nothing, concurrent transfers conserve money.
2. **TEXT decimals cannot be updated in SQL** (no `balance = balance + ?`), so every write is
   read, compute in JS, compare-and-set. SQLite INTEGER (64 bit) cannot hold DECIMAL(36,18).
3. **Hot-account contention is quadratic.** 50 simultaneous writers on one account needed ~1275
   CAS attempts (about 25 per write) and took ~2.3 s locally; with real network latency to D1 it is
   worse. CSV/OFX imports, bank-style bulk loads and background jobs would hit this.
4. Upstream writers that rely on row locks (import re-checks, absorb, rebuild of balance history,
   nightly sweep) have no equivalent in plain D1.

## Recommendation (to confirm)

- Keep D1 as the system of record, but route ALL ledger writes of one user through a per-user
  **Durable Object** (single-threaded: read-modify-write needs no CAS, no retries, and also gives
  the missing row-lock semantics). The DO calls D1 `batch()` (or uses its own SQLite and `transactionSync`).
- Keep the CAS + guarded `batch()` code from this spike as the DO's last line of defence and as the
  plain-D1 path for low-contention reads/writes.
- Bulk operations (imports, restore, rebuild) must be a single batch with one balance update, never per row.
- Not covered by this spike: base-currency mirrors (`ref*` columns), `Balances` daily history rebuild,
  seam logic (upstream seam is bank-sync only and goes away), hooks bypass paths. Next step: port
  `update-transaction`, balance history rebuild and `ledger-writers.md` invariants on top of the DO.
