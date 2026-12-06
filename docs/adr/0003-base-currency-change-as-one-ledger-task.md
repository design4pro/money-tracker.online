# A base currency change is one LedgerDO task, awaited by the request

Status: accepted, pending `docs/research/do-long-call-from-request.md` (Durable Object call lifetime when the calling
request is cancelled, and wall-time limits on a request awaiting a long Durable Object call).

Changing the base currency writes `user_settings.base_currency_code` and then revalues every account and transaction,
both inside one task on the user's `LedgerDO` (ADR-0001). `PUT /settings` awaits that task and answers only when the
revalue has finished or failed. Every other ledger write queues behind the task in `LedgerDO` and runs once it is done,
so a write is never priced in a half-revalued ledger and is never refused.

Upstream (MoneyMatter) holds a Redis lock for an async job instead: every authenticated mutating route answers 423
`baseCurrencyChangeInProgress` while the lock is held, except a listed set, and the UI polls a status endpoint. We do
not port that. The per-user queue in `LedgerDO` already gives the ordering the lock exists for, so a lock flag, a 423
response, the exempt-route list and the status endpoint would be a second mechanism guarding the same thing.

## Considered options

- Upstream lock: a flag in D1 or the Durable Object, 423 on mutating routes, a status endpoint polled by the UI.
  Rejected: duplicates the `LedgerDO` queue, and every new route has to decide whether it is exempt.
- Today's fire-and-forget revalue in `waitUntil`, with the setting written outside `LedgerDO`. Rejected: a failed
  revalue is only logged, the user never learns of it, and saving the same currency again does not retry it.

## Consequences

- Saving the same base currency again re-runs the revalue, so a failed or partial revalue is retried by saving again.
- The settings form stays pending until the revalue finishes; the duration grows with the size of the ledger.
- Writes outside the ledger (categories, tags, payees, goals, recurring rules, budgets, other settings) are not
  ordered against a base currency change.
- If the research shows a request cannot reliably await a long Durable Object call, this decision is revisited
  before implementation.
