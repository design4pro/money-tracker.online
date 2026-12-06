# A base currency change is one LedgerDO task, awaited by the request

Status: superseded by ADR-0004 (`0004-base-currency-change-revalued-per-account-by-alarm.md`). Research: `docs/research/do-long-call-from-request.md`.

Changing the base currency writes `user_settings.base_currency_code` and then revalues every account and transaction,
both inside one task on the user's `LedgerDO` (ADR-0001). `PUT /settings` awaits that task and answers only when the
revalue has finished or failed. Every other ledger write queues behind the task in `LedgerDO` and runs once it is done,
so a write is never priced in a half-revalued ledger and is never refused.

Upstream (MoneyMatter) holds a Redis lock for an async job instead: every authenticated mutating route answers 423
`baseCurrencyChangeInProgress` while the lock is held, except a listed set, and the UI polls a status endpoint. We do
not port that. The per-user queue in `LedgerDO` already gives the ordering the lock exists for, so a lock flag, a 423
response, the exempt-route list and the status endpoint would be a second mechanism guarding the same thing.

## What the platform guarantees

From the research (Cloudflare docs, not yet measured on staging):

- A Durable Object method runs to completion when its caller disconnects or the RPC call is cancelled. If the user
  closes the page, the revalue still finishes; only the Worker's response and logging after the `await` may not run.
- Neither an HTTP Worker nor a Durable Object call has a wall-time limit while the caller stays connected.
- CPU is limited per Durable Object invocation, 30 s by default, and counts only active CPU, not D1 waits.
- D1 allows 1000 queries per Worker invocation on the Paid plan, a `db.batch()` counting as one. Whether a Durable
  Object RPC invocation is counted the same way is not documented, so the revalue is built as if it were.
- The ordering comes from `LedgerDO`'s own promise queue, not from the platform: awaiting D1 lets other calls
  interleave. The queue lives in memory and is lost if the object is evicted or reset.

## Mitigations in this decision

- The task runs inside `LedgerDO`'s own `ctx.waitUntil`, and `apps/api/wrangler.jsonc` sets the
  `durable_object_io_tasks_prevent_eviction` compatibility flag (top level and staging; the compatibility date stays
  2026-08-01). Pending `waitUntil` promises then keep the object in memory for up to 15 minutes, so the change is not
  evicted while it waits on D1, whether or not the caller is still connected.
- `limits.cpu_ms` is set to 300000 in `apps/api/wrangler.jsonc`, so a large revalue stays under the CPU limit.
- The revalue batches its D1 work so the number of queries grows with the number of accounts, not with the number of
  transactions or currency-days: exchange rates are loaded once per currency pair instead of per day, and updates go
  out in `db.batch()` calls. A large history stays well under 1000 queries per invocation.
- Proof: a unit test counts the D1 calls of a revalue over several accounts, two foreign currencies and a year of
  daily transactions and asserts that the count does not grow with the number of days; the PR that lands the change
  records one staging run over a large synthetic history, with its time and CPU.

## Considered options

- Upstream lock: a flag in D1 or the Durable Object, 423 on mutating routes, a status endpoint polled by the UI.
  Rejected: duplicates the `LedgerDO` queue, and every new route has to decide whether it is exempt.
- Today's fire-and-forget revalue in `waitUntil`, with the setting written outside `LedgerDO`. Rejected: a failed
  revalue is only logged, the user never learns of it, and saving the same currency again does not retry it.
- 202 with a persisted "revaluing" status and a resumable revalue driven by an alarm or a Workflow. Safer against an
  object reset mid-revalue, but more moving parts; left as the follow-up below, not part of this decision.

## Consequences

- Saving the same base currency again re-runs the revalue, so a failed or partial revalue is retried by saving again.
  The revalue is applied per account, so a reset part way leaves some accounts revalued and others not until then.
- The settings form stays pending until the revalue finishes; the duration grows with the size of the ledger.
- Writes outside the ledger (categories, tags, payees, goals, recurring rules, budgets, other settings) are not
  ordered against a base currency change.
- Follow-up: `PUT /settings` answers 202, the change's status is stored and readable, and the revalue resumes after a
  reset (an alarm in `LedgerDO` or a Workflow whose steps call `LedgerDO`). It supersedes this decision when it lands.
