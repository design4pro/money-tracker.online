# @mt/ledger

Ledger writes on D1, ported from the upstream rules in `legacy/moneymatter/.claude/docs/ledger-writers.md`.

Invariant: `currentBalance = initialBalance + SUM(signed amount)` over real rows (not planned, not trashed), in the
account's currency and mirrored in the base currency (`ref*`). Amounts are unsigned; `type` gives the direction.

- `createTransaction`, `trashTransaction`, `restoreTransaction`, `createTransfer`: one atomic D1 batch per write,
  made of a compare-and-set on `accounts.version` plus follow-up statements guarded with `WHERE changes() = 1`.
- `rebuildBalances`: derived daily history (`balances`), one row per UTC day that has a real transaction. It runs as a
  separate idempotent batch after the write, so a failure leaves a stale history, never a wrong balance.
- `checkInvariant`: recomputes the invariant from the rows; for tests and a future sweep.

Callers must go through the per-user `LedgerDO` in `apps/api`, which serializes writers. Without it the code stays
correct but retries the compare-and-set under contention (see `spikes/ledger-d1/README.md`).

Not ported yet: editing a transaction, trashing or restoring a whole transfer, bulk operations, planned-to-real flips,
exchange-rate conversion (callers pass `refAmount`), the nightly sweep.
