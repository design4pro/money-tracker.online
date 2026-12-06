# A base currency change is saved at once and revalued per account by a LedgerDO alarm

Status: accepted. Supersedes ADR-0003. Research: `docs/research/do-long-call-from-request.md`,
`docs/research/do-long-call-followups.md`. Grill: `docs/plans/base-currency-async-revalue.grill.md`.

`PUT /settings` with a new base currency no longer waits for the revalue. Inside the user's `LedgerDO` (ADR-0001) it
checks budget amounts (409 `base_currency_locked_by_budget` stays synchronous), saves the base currency in one D1 batch
(clearing budget amounts when asked), records the change as running in the object's own SQLite storage, and answers
202 with the change's status. The revalue then runs from a `LedgerDO` alarm, one account at a time: each account step
is its own task on the object's queue, so other ledger writes run between account steps and never wait for the whole
revalue. The alarm re-arms itself until every account is done. After a reset, the resumed revalue goes first in the
queue.

The status lives in `LedgerDO` storage, not in D1, so no migration is needed. It is read through a light RPC that does
not queue behind the ledger writes, and `GET /settings` returns it as a nullable `baseCurrencyChange` field
`{ state: 'running' | 'failed' | 'done', baseCurrencyCode, accountsDone, accountsTotal, skipped }`; the 202 returns the
same object, and `done` stays until the next change.

## Why

ADR-0003 awaited the whole revalue in one task held in memory. The queue in `LedgerDO` is in memory and is lost when
the object is evicted or reset, and a large ledger kept the settings form pending and every other write waiting. An
alarm has at-least-once delivery, retries an uncaught throw with backoff, and runs one handler at a time per object,
which a promise held in memory does not give. Re-running one account's revalue is idempotent, because it recomputes
every value from the amounts in the account's own currency, so an account step can be repeated after a reset or a
duplicate alarm.

## Considered options

- One awaited task (ADR-0003). Rejected: lost on reset, the request and every write wait for the whole ledger.
- A Workflow whose steps call `LedgerDO`. Rejected: a second binding and deployment unit for what one object's alarm
  does; a step that times out while the `LedgerDO` call it made keeps running can apply the same account twice in
  parallel with the next attempt.
- A gate on ledger writes while the change runs (423 like upstream, or every write queued behind the revalue).
  Rejected: writes would wait for, or be refused during, the whole revalue. Interleaving per account is safe because
  the base currency is saved before the first account step, so every write in between is priced in the new currency.
- Status in a D1 table. Rejected: needs a migration and a second writer for state only `LedgerDO` changes.

## Consequences

- Until the change is done, accounts not yet revalued still carry base-currency values in the previous currency, so
  totals across accounts mix the two.
- A newer change wins: a different currency restarts from the first account; the same currency while running answers
  the current status; the same currency after a failure restarts. No 409 for a change in progress.
- A failing account step is retried automatically with backoff, then the change becomes `failed` with its progress;
  the user retries by saving the same currency again.
