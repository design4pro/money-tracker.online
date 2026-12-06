# A base currency change is saved at once and revalued per account by a LedgerDO alarm

Status: accepted. Supersedes ADR-0003. Research: `docs/research/do-long-call-from-request.md`,
`docs/research/do-long-call-followups.md`. Grill: `docs/plans/base-currency-async-revalue.grill.md`.

`PUT /settings` with a new base currency does not wait for the revalue. Inside the user's `LedgerDO` (ADR-0001), as one
task on the object's queue, it:

1. checks budget amounts (409 `base_currency_locked_by_budget` stays synchronous);
2. writes the change record to the object's own SQLite storage: the new currency, `state: 'running'`, `startedAt`, and
   the ids of the user's accounts at this moment, and sets the alarm in the same task;
3. saves the base currency in one D1 batch, clearing budget amounts when asked; if that batch throws, it puts the
   previous record and its alarm back (or deletes both when there was none), and the request answers 500;
4. answers 202 with the change's status.

The first account step cannot run before the D1 save: steps run on the same queue as the start, behind it.

A user with no accounts has nothing to revalue: the change is `done` within the same task, with `accountsDone` and
`accountsTotal` 0, no alarm is set, and the request answers 200.

The record goes first so that a reset between the two writes never leaves a saved currency with nothing to revalue
it. A record whose currency differs from the one saved in D1 (the batch failed, or a later restore replaced it) is
dropped by the alarm, which compares the two before every account.

The alarm revalues at most 25 accounts per run. Each account is its own task on the object's queue, so other ledger
writes run between accounts and never wait for the whole revalue; each account step reads its rows and exchange rates
fresh when it runs, and the record's progress is saved after every account. A step reads the record when it runs and
stops if the record now names a different change (another currency or another `startedAt`), so a stale step never
saves progress into a newer change. When the run's accounts are done, the
alarm sets itself again for now, until every account is done. Nothing runs inside `blockConcurrencyWhile` except the
constructor reading the record; when a change is running and not waiting on a backoff (`attempts` is 0), the constructor puts
its next step at the head of the queue without awaiting it, so after a reset the revalue goes before any write that
arrives. A change that waits on a backoff is left to its alarm, so a wake-up does not retry early.

A change covers the accounts recorded when it started. An account created later is priced in the new currency already
and is skipped; an account removed in the meantime counts as done.

An account step that fails is retried up to 5 times with backoff of 2, 4, 8, 16 and 32 s; then the change becomes
`failed` with `error: 'revalue_failed'`. The cause goes to the log only. The platform's own alarm retries on an
uncaught throw are a backstop, not the retry budget.

The status lives in `LedgerDO` storage, not in D1, so no migration is needed. It is read through a light RPC that does
not queue behind the ledger writes, and `GET /settings` returns it as a nullable `baseCurrencyChange` field
`{ state: 'running' | 'failed' | 'done', baseCurrencyCode, startedAt, accountsDone, accountsTotal, skipped, error? }`
(`startedAt` an ISO timestamp); the 202 returns the same object, and `done` stays until the next change. Every
`GET /settings` makes this one status call to the object.

`PUT /settings` answers by the state of the change it returns:

- 202 whenever that state is `running`: a change started, restarted, or already running for the same currency;
- 200 when nothing starts: the stored currency saved again after its change is `done`, or a user with no accounts;
- 409 `base_currency_locked_by_budget` and 422 for an unknown currency, as before;
- a failed D1 batch throws to the global handler, which answers 500 `internal_error`.

Saving the stored currency when the object has no change record at all starts a full change and answers 202. Users
whose revalue failed or was cut under ADR-0003 have the new currency saved and no record, and saving again was their
only retry, so it stays one.

Each event of a change writes one JSON log line with `msg: 'base_currency_change'` and `event` one of `started`,
`account_failed`, `failed`, `done` or `dropped`, with the user id (never the email); only `account_failed` and
`failed` carry the cause.

Deleting the user (`LedgerDO.deleteAccount`) also deletes the object's alarm and storage.

## Why

ADR-0003 awaited the whole revalue in one task held in memory. The queue in `LedgerDO` is in memory and is lost when
the object is evicted or reset, and a large ledger kept the settings form pending and every other write waiting. An
alarm has at-least-once delivery, retries an uncaught throw with backoff, and runs one handler at a time per object,
which a promise held in memory does not give. Re-running one account's revalue is idempotent, because it recomputes
every value from the amounts in the account's own currency, so an account step can be repeated after a reset or a
duplicate alarm. A transfer's income leg takes the source leg's amount in its own currency, never its base-currency
value, so the order in which accounts are revalued does not matter.

The alarm, not `ctx.waitUntil`, keeps the object alive while the revalue runs, so the revalue no longer uses
`waitUntil`. `apps/api/wrangler.jsonc` keeps `durable_object_io_tasks_prevent_eviction` and `limits.cpu_ms` 300000,
with comments that point to this ADR.

## Considered options

- One awaited task (ADR-0003). Rejected: lost on reset, the request and every write wait for the whole ledger.
- A Workflow whose steps call `LedgerDO`. Rejected: a second binding and deployment unit for what one object's alarm
  does; a step that times out while the `LedgerDO` call it made keeps running can apply the same account twice in
  parallel with the next attempt.
- A gate on ledger writes while the change runs (423 like upstream, or every write queued behind the revalue).
  Rejected: writes would wait for, or be refused during, the whole revalue. Interleaving per account is safe because
  the base currency is saved before the first account step, so every write in between is priced in the new currency.
- Status in a D1 table. Rejected: needs a migration and a second writer for state only `LedgerDO` changes.
- D1 save before the storage record. Rejected: a reset between the two leaves the new currency saved with no record,
  so nothing revalues the ledger and nothing tells the user.
- The whole revalue in one alarm run. Rejected: the D1 query limit inside a Durable Object is undocumented, and a run
  that dies part way repeats every account.

## Consequences

- Until the change is done, accounts not yet revalued still carry base-currency values in the previous currency, so
  totals across accounts mix the two.
- A newer change wins: a different currency restarts from the first account; the same currency while running answers
  the current status; the same currency after a failure restarts. No 409 for a change in progress.
- The user retries a failed change by saving the same currency again; there is no separate retry route.
- The web app shows progress in the settings card and, on every other page under `_app`, in a non-blocking alert. It
  learns of a change from the `_app` loader's `GET /settings` on navigation and polls every 2 s only while a change is
  running; it does not poll otherwise.
- `LedgerDO.revalue()`, `revalueUser` and the synchronous `changeBaseCurrency` result are removed with this change.
- Proof: API tests drive the alarm with `runDurableObjectAlarm`, a unit test shows the resume goes before a queued
  write, and the PR records one staging run over a large synthetic history; further measurements are a follow-up
  issue.
