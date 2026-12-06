# Per-user Durable Object serializes all ledger writes

Every write to a user's ledger (transactions, transfers, imports, restores, revalues) goes through one Durable Object per user, `LedgerDO`, addressed by the user id. D1 has no interactive transactions or row locks, and balances are TEXT decimals that cannot be updated in SQL, so each write is read, compute, compare-and-set on `accounts.version`. The ledger spike (`spikes/ledger-d1/README.md`) showed this is correct but contends quadratically on a busy account (about 25 CAS attempts per write with 50 concurrent writers). A single-threaded Durable Object per user removes the contention and gives the missing row-lock semantics; D1 stays the system of record.

## Consequences

- Base-currency pricing happens inside the Durable Object's queue, so a write is priced and applied in one step.
- The compare-and-set and `changes() = 1` guards stay as a last line of defence, not as the concurrency mechanism.
- Bulk operations (imports, restores, rebuilds) are one batch with one balance update per account, never per row.
- Writing to ledger tables directly from a route, bypassing `LedgerDO`, is a bug.
