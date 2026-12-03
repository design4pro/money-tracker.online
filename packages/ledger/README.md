# @mt/ledger

Ledger writes on D1, ported from the upstream rules in `legacy/moneymatter/.claude/docs/ledger-writers.md`.

Invariant: `currentBalance = initialBalance + SUM(signed amount)` over real rows (not planned, not trashed), in the
account's currency and mirrored in the base currency (`ref*`). Amounts are unsigned; `type` gives the direction.

Every write is one atomic D1 batch. The first statement is a compare-and-set on `accounts.version`. The statements
after it only run if the one before them changed a row (`WHERE changes() = 1`).

- Transactions: `createTransaction`, `updateTransaction` (it can also move a row to another account or between planned
  and real), `trashTransaction`, `restoreTransaction`, and the bulk versions `trashTransactions`,
  `restoreTransactions`, `deleteTrashedTransactions`.
- Transfers: `createTransfer`, `setTransferTrashed` (both legs go to the trash and back together), `updateTransfer`
  (both legs and up to four accounts in one batch), `deleteTrashedTransfer` (removes both trashed legs for good).
- Other writes: `adjustBalance`, `applyRevalue` (rewrites the base-currency values after the base currency changes),
  `purgeTrash`.
- `withCasSet`: the compare-and-set helper for a write that touches several accounts at once.
- `rebuildBalances`: derived daily history (`balances`), one row per UTC day that has a real transaction. It runs as a
  separate idempotent batch after the write, so a failure leaves a stale history, never a wrong balance.
- `checkInvariant`: recomputes the invariant from the rows; for tests and a future sweep.

Callers must go through the per-user `LedgerDO` in `apps/api`, which serializes writers. Without it the code stays
correct but retries the compare-and-set under contention (see `spikes/ledger-d1/README.md`).

The ledger does not convert currencies. Callers pass `refAmount`; `updateTransfer` asks a `price` callback when it
needs a new one. Not ported yet: the nightly invariant sweep.
