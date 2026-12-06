# Long Durable Object calls from a Worker request (base currency revalue)

Date: 2026-12-06. Branch: `feat/p0-parity-batch`. Sources: developers.cloudflare.com (pages fetched 2026-12-06) and `apps/api` at `e503dd8`.

## Question

If a base currency change becomes one `LedgerDO` task (write the setting, revalue every balance and transaction in D1, seconds to tens of seconds), and `PUT /settings` awaits that RPC call, is that safe? Specifically: (1) does the DO keep running when the caller goes away, (2) what are the time and CPU limits, (3) does the long call block other ledger writes, (4) what is the recommended pattern for long work?

## Answer first

1. A Durable Object method keeps running to completion when its caller disconnects or the RPC call is cancelled. The docs state this for RPC methods and for a DO `fetch()` handler. The caller's execution context is cancelled; the DO's work is not.
2. There is no wall-clock limit on a DO request while the caller stays connected, and none on an HTTP Worker. CPU is 30 s per invocation by default (configurable up to 300 s with `limits.cpu_ms`) and counts only active CPU, not D1 waits. The docs do not say what happens at the CPU limit beyond "heightened chance the object is evicted and reset".
3. Awaiting D1 does let other requests interleave in the DO. "Every ledger write waits behind it" holds in this repo only because `LedgerDO` chains operations on an explicit promise queue (`#serial`), not because of the platform.
4. Documented patterns: `ctx.waitUntil` in the DO (blocks eviction up to 15 min per operation), alarms (15 min wall time, at-least-once, retried), Workflows (unlimited wall time per step, CPU per step 30 s default).

Recommendation: see the end. Short version: awaiting is not unsafe for correctness, but a 202 + status shape is the safer contract. The current code already detaches the revalue with `waitUntil`.

## 1. Caller disconnect and cancellation

Facts:

- For RPC, "if the client disconnects, the server's execution context is canceled immediately, regardless of whether stubs still exist. A client that is itself another Worker is considered to have disconnected when its own execution context ends." Source: https://developers.cloudflare.com/workers/runtime-apis/rpc/lifecycle/ (section on execution contexts).
- "A Durable Object's method still runs to completion when its call is canceled." Same page, and the flag description for `rpc_dispose_cancels_call`: "A Durable Object's pending I/O belongs to the object, not to the call that started it, so canceling a call does not stop the work: the method runs to completion, just as a Durable Object's `fetch()` handler keeps running when its client disconnects." Source: https://developers.cloudflare.com/workers/configuration/compatibility-flags/ (section "Disposing a pending RPC call cancels it").
- To stop a DO method early, the caller must tell the object (for example by calling another method). Passing an `AbortSignal` over RPC is experimental behind `enable_abortsignal_rpc`. Same flag section.
- `rpc_dispose_cancels_call` (disposing the pending promise rejects the caller with `AbortError`) becomes the default on compatibility dates on or after 2027-01-12. Our `apps/api/wrangler.jsonc` has `compatibility_date` 2026-08-01. Same flag section.
- RPC vs fetch: the docs give the same outcome for both (DO work continues). They differ on the caller side: a Worker HTTP handler's context "may also end early if the client disconnects before receiving a response" and work not passed to `ctx.waitUntil` "may be canceled" (https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/workers/runtime-apis/context/). So the calling Worker's own code after the `await` (response building, logging) may not run after a disconnect; the DO side still finishes. `request_signal_passthrough` only forwards the incoming request's `AbortSignal` to subrequests made with `fetch()` (https://developers.cloudflare.com/workers/configuration/compatibility-flags/); it does not stop a DO's running method.
- `ctx.waitUntil()` in the calling Worker extends execution "up to 30 seconds after the response is sent or the client disconnects", shared across all `waitUntil` calls of the request; unsettled promises are cancelled and a warning is logged. Source: https://developers.cloudflare.com/workers/runtime-apis/context/ (waitUntil section).
- Eviction while the DO is running: pending RPC or `fetch()` calls to another DO, service binding requests and `waitUntil` promises keep the DO in memory (up to 15 minutes per operation) for compatibility dates on or after 2026-10-01, or with `durable_object_io_tasks_prevent_eviction`. Outbound `fetch()` to external services and TCP sockets already did. Source: https://developers.cloudflare.com/changelog/post/2026-10-01-pending-io-keep-alive/. Our date 2026-08-01 is earlier. D1 binding calls are not listed in that changelog.

Inference: with our current 2026-08-01 date, the facts above say a DO method runs to completion, but they do not list a D1 query as pending I/O that blocks eviction. A revalue that spends most of its time awaiting D1 is within the "request, RPC call, response stream, WebSocket, or pending I/O is in flight" wording of https://developers.cloudflare.com/durable-objects/platform/limits/ ("Durable Objects remain active while ..."), but I did not find a statement that names D1.

## 2. Time and CPU limits

Facts:

- HTTP Worker duration: "There is no hard limit on duration for HTTP-triggered Workers. As long as the client remains connected ..." and "There is no set time limit on individual subrequests." Source: https://developers.cloudflare.com/workers/platform/limits/ (Duration, Subrequests).
- DO wall time: "No hard limit while the caller stays connected to the Durable Object" (RPC/HTTP). Alarm handlers: 15 minutes. Source: https://developers.cloudflare.com/durable-objects/platform/limits/ (Wall time limits by invocation type).
- DO CPU: "By default, the maximum CPU time per Durable Objects invocation (HTTP request, WebSocket message, or Alarm) is set to 30 seconds", raised per DO class with `limits.cpu_ms` (docs example 300000 = 5 min). CPU is active processing only: "not time spent waiting on network requests, storage calls, or other general I/O". Source: https://developers.cloudflare.com/durable-objects/platform/limits/ ("Can I increase Durable Objects' CPU limit?"). No `limits` block exists in `apps/api/wrangler.jsonc` today (grep found none), so the default 30 s applies.
- Exceeding CPU: "Each incoming HTTP request or WebSocket message resets the remaining available CPU time to 30 seconds ... If you consume more than 30 seconds of compute between incoming network requests, there is a heightened chance that the individual Durable Object is evicted and reset." Same page, footnotes 4 and 7. The error-handling page says infrastructure exceptions can carry `.remote = true` "when the Durable Object exceeds its memory or CPU limits" (https://developers.cloudflare.com/durable-objects/best-practices/error-handling/).
- In-flight work on shutdown: HTTP and RPC requests that do not touch storage may finish; a request that tries to access storage is stopped immediately with an error; on runtime updates in-flight requests have up to 30 s. Source: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/. After a reset the class constructor runs again and in-memory state (including a promise queue) is lost.
- `blockConcurrencyWhile` callbacks have a 30 s timeout and the object is reset when exceeded. Source: https://developers.cloudflare.com/durable-objects/api/state/.
- Subrequests: Workers Paid 10,000 per invocation (https://developers.cloudflare.com/workers/platform/limits/). D1 lists "Queries per Worker invocation" 1000 on Paid, with `db.batch()` counting as one; maximum SQL query duration 30 s (https://developers.cloudflare.com/d1/platform/limits/).

Unconfirmed: whether the D1 1000-queries-per-invocation limit applies to a DO RPC invocation and how it is counted for a long RPC method. The D1 page says "per Worker invocation" and DOs are Workers, but I found no DO-specific statement.

Relevant to our code (inference from `apps/api/src/lib/revalue.ts`): `revalueUser` runs per account one SELECT of its transactions, one SELECT per 50 transfer ids, then `applyRevalue`, plus rate lookups cached per (currency, day) in `refConverter`. Query count grows with accounts, transfers and distinct currency-days, so a large history could approach 1000 D1 calls in one invocation if that limit applies. CPU is mostly Big.js conversion plus row mapping; D1 waits do not count.

## 3. Interleaving and queueing in the DO

Facts:

- Input gates only protect during storage operations: "Non-storage I/O like `fetch()` or writing to R2 allows other requests to interleave, which can cause race conditions." and "Awaiting async operations like `fetch()` or KV storage methods opens the input gate, allowing other requests to interleave." Source: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/. The original design text: "While a storage operation is executing, no events shall be delivered to the object except for storage completion events" (https://blog.cloudflare.com/durable-objects-easy-fast-correct-choose-three/).
- D1 is a separate service, not DO storage, so awaiting it is non-storage I/O. Inference from the two points above; the docs do not mention D1 by name in the gate pages.
- `blockConcurrencyWhile` across I/O is called an anti-pattern: "equivalent to holding a lock across I/O ... blocks all other requests". Same rules page. It also has the 30 s timeout above, so it cannot be the mutex for a revalue of tens of seconds.
- An object has a soft limit of 1,000 requests per second; excess requests are queued and then fail with an overloaded error ("too many requests being queued due to slow or excessive I/O" is named as a cause). Sources: durable-objects/platform/limits and best-practices/error-handling pages above.

Repo mechanism (`apps/api/src/ledger-do.ts` at `e503dd8`):

```ts
#tail: Promise<unknown> = Promise.resolve();
#serial<T>(operation: () => Promise<T>): Promise<T> {
  const result = this.#tail.then(operation);
  this.#tail = result.catch(() => undefined);
  return result;
}
```

The class comment says: "D1 calls are asynchronous and a Durable Object interleaves requests at every await on them, so operations are chained explicitly: each one starts only after the previous one finished." `revalue()` already uses it: `return this.#serial(() => revalueUser(getDb(this.env.DB), this.env.DB, this.#userId()))`. So ledger writes do wait behind a revalue, by our own queue. Consequences:

- Inference: a pure read RPC that does not go through `#serial` is not blocked.
- Inference: the queue is in memory. If the DO is evicted or reset (CPU, deploy, shutdown), queued operations and the in-progress revalue are lost; the callers get errors and the revalue is only partially applied, per account (`applyRevalue` is called once per account).
- Queued writes can stack up for the revalue duration; many of them can surface as overloaded or timed-out calls for the clients. I found no documented per-request queue timeout.

## 4. Patterns for long work

Facts:

- `ctx.waitUntil` in a DO: "A promise passed to `waitUntil` prevents eviction until it settles or for up to 15 minutes, whichever comes first. It doesn't change when a request or RPC completes." Source: https://developers.cloudflare.com/durable-objects/api/state/ and the lifecycle page. No retry if the object is reset.
- Alarms: one alarm per object ("a single alarm at a time"), at-least-once, retried automatically on throw with exponential backoff starting at 2 s and up to six retries; do not repeat automatically; handler should be idempotent ("In rare cases, alarms may fire more than once"). Wall time 15 minutes; CPU 30 s default under the same `limits.cpu_ms`. Sources: https://developers.cloudflare.com/durable-objects/api/alarms/, https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/, durable-objects/platform/limits.
- Workflows (Paid): CPU per step 30 s default, configurable to 5 min; wall time per step unlimited; 10,000 steps default (up to 25,000); 50,000 concurrent instances per account; completed-instance retention 7 days default (up to 30); persisted state 1 GB; 100 instance creations per second per Workflow. Source: https://developers.cloudflare.com/workflows/reference/limits/. Steps retry and persist their result, so work can be split into per-account steps. A Workflow step that writes the ledger would still need to call `LedgerDO` so the write goes through the queue.
- Rules page guidance on shutdown: no shutdown hooks; "write state incrementally so an object can resume after a shutdown".
- Current code: `PUT /settings` in `apps/api/src/routes/currencies.ts` writes `userSettings` itself, then calls `c.executionCtx.waitUntil(c.env.LEDGER.getByName(userId).revalue()...)` and returns `{ baseCurrencyCode }` right away. It writes the setting outside the DO queue, then queues the revalue. Per section 1, the Worker's `waitUntil` ends after at most 30 s but the DO method keeps running regardless.

## What remains unknown

- Whether a pending D1 call keeps a DO alive on a compat date before 2026-10-01 (not listed in the changelog).
- Whether D1's "1000 queries per Worker invocation" applies to a DO RPC invocation and how it counts a long call.
- What exactly happens to partially applied D1 writes when a DO is reset mid-revalue (the lifecycle page only describes storage access of the DO itself).
- Any per-request queueing timeout inside a DO.
- Behaviour was not tested; every claim is from docs, none from a run on staging.

## Recommendation (facts above, my judgement below)

Judgement, not a decision: awaiting the DO revalue inside `PUT /settings` is safe for data, because the DO finishes even if the client leaves, and the DO queue keeps writes ordered. It is a poor contract for the user: the request stays open for tens of seconds, the Worker's own context can be cancelled on disconnect (so no response, no logging), and the ledger writes queued behind it can pile up. The 2027-01-12 compat default for `rpc_dispose_cancels_call` does not change DO completion.

The safer shape is 202 + a status: set the base currency and a "revaluing" marker durably (in the same DO task or first thing in it), return 202, let the DO continue, and expose the status (for example a column on `userSettings` or a status endpoint). To survive resets, make the revalue resumable and idempotent (per-account progress persisted, re-run from an alarm) rather than relying on the in-memory `#tail` and `waitUntil`. Workflows add durability and retries but also another moving part; an alarm-driven loop inside `LedgerDO` fits the existing single-writer design. Either way, verify the 1000 D1 query question on staging with a large history before relying on a single invocation.
