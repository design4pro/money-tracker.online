# Follow-ups to the long DO call research: D1 and eviction, D1 query count, queue timeouts, alarm and Workflow guarantees

Date: 2026-12-06. Issue: design4pro/money-tracker.online#147 (asynchronous, resumable base currency revalue in `LedgerDO`, driven by a DO alarm or a Workflow). Builds on `docs/research/do-long-call-from-request.md`, which is not repeated.

Sources: developers.cloudflare.com pages fetched 2026-12-06 (page `dateModified` noted where shown) and `cloudflare/workerd` at `cf5c5f4ba246ebc29223c6c838b7f28cb1a08033` (2026-12-03). Our config (`apps/api/wrangler.jsonc`): `compatibility_date` 2026-08-01, flags `nodejs_compat` and `durable_object_io_tasks_prevent_eviction`, `limits.cpu_ms` 300000, no `limits.subrequests`.

## Questions

1. Do pending D1 binding calls count as pending I/O that keeps a Durable Object in memory? For our setup (date 2026-08-01 plus the flag) and for dates on or after 2026-10-01.
2. How is the D1 limit of 1000 queries per invocation counted inside a DO RPC method, an alarm handler and a Workflow step?
3. Can calls queued inside a DO time out (RPC on an in-object promise queue, input and output gates, `blockConcurrencyWhile`)? What do alarms and Workflows guarantee?

## Answer first

1. **Unknown for D1, by name.** No primary source lists a D1 binding call as pending I/O that blocks eviction. The documented list is: service binding requests, DO RPC calls, outbound `fetch()`, TCP sockets, outbound WebSockets, `container.monitor()`, `ctx.waitUntil()` promises, pending `setTimeout`/`setInterval`. The setup is identical for both of your cases: the flag `durable_object_io_tasks_prevent_eviction` is the opt-in for dates before 2026-10-01 and is the default on or after it, so 2026-08-01 plus the flag behaves like a date on or after 2026-10-01. A `waitUntil` promise is on the list whatever it awaits, so work wrapped in `ctx.waitUntil` is covered without settling the D1 question (inference). Measurement: section 1.
2. **Unknown for DOs, Workers and Workflows alike; the docs also disagree on the number.** The D1 limits page says "Queries per Worker invocation: 1000 (Workers Paid)"; the Workers limits page says subrequests (D1 named) are 10,000 per invocation on Paid, and "Subrequests to internal services" match the configured limit (default 10,000). Neither page defines "invocation" for a DO RPC method, an alarm or a Workflow step, and the counter is not in the open workerd source. A `db.batch()` counts as one. Measurement: section 2.
3. **Partly documented.** `blockConcurrencyWhile` has a 30 s timeout that cancels the call and resets the object (docs and workerd source). Calls queued behind your own promise queue have no documented timeout; a DO that receives too many requests returns an overloaded error after attempting to queue them, with no queue timeout stated. Input and output gates have no timeout in the workerd source (input gate), or only a hook that defaults to none (output gate). Alarms: at-least-once, retried on an uncaught exception with exponential backoff from 2 s, up to 6 retries, 15 min wall time, CPU per invocation 30 s by default (we set 300 s). Workflow steps: default 5 retries with 10 s exponential backoff, 10 min timeout per attempt, wall time per step unlimited, CPU per step 30 s default up to 5 min.

## 1. Do pending D1 calls keep a DO in memory?

Facts:

- Lifecycle page, "Pending operations prevent eviction": "Pending I/O and open outbound connections prevent a Durable Object from being evicted. Examples include service binding requests, Durable Object remote procedure call (RPC) calls, outbound `fetch()` requests, `this.ctx.container.monitor()`, promises passed to `this.ctx.waitUntil()`, and pending `setTimeout()` and `setInterval()` timers. TCP sockets and outbound WebSockets also prevent eviction." "Each operation prevents eviction until it completes or for up to 15 minutes from when it starts, whichever comes first. Operations started together do not combine their windows." Source: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/ (modified 2026-10-30). The word "Examples" makes the list non-exhaustive; D1 is not in it, and the page does not mention D1 at all.
- Changelog 2026-10-01: the list above is the new behaviour, "on by default" for compatibility date `2026-10-01` or later; earlier dates use `durable_object_io_tasks_prevent_eviction`; opt out with `durable_object_io_tasks_do_not_prevent_eviction`. The only binding named is service bindings; D1, KV, R2 and Queues are not mentioned. Outbound `fetch()`, TCP sockets and outbound WebSockets "already" prevented eviction before. Source: https://developers.cloudflare.com/changelog/post/2026-10-01-pending-io-keep-alive/.
- Flag reference: with the flag "pending I/O keeps a Durable Object in memory after the client disconnects or drops its reference to the object", and "Without this flag, a Durable Object with no connected client can be evicted while these operations are still pending." Source: https://developers.cloudflare.com/workers/configuration/compatibility-flags/ (section for `durable_object_io_tasks_prevent_eviction`).
- workerd only defines the flag: `durableObjectIoTasksPreventEviction @190`, enable date 2026-10-01, comment "Allows the runtime to track actor IoContext wait-until tasks to prevent Durable Object eviction. The runtime limits how long each task provides eviction protection." The flag is not read anywhere else in the open source (grep found only `compatibility-date.capnp` and a test), so the eviction logic is in closed code. Source: https://github.com/cloudflare/workerd/blob/cf5c5f4ba246ebc29223c6c838b7f28cb1a08033/src/workerd/io/compatibility-date.capnp (lines 1676-1681).
- The D1 binding is an ordinary `Fetcher`: `makeBinding(env: { fetcher: Fetcher })`, with queries sent by `fetcher.fetch(...)` and `fetcher.query(...)`. Source: https://github.com/cloudflare/workerd/blob/cf5c5f4ba246ebc29223c6c838b7f28cb1a08033/src/cloudflare/internal/d1-api.ts (lines 162-168, 369, 862-866, 1038-1039).
- Limits page, "Durable Objects remain active while a request, RPC call, response stream, WebSocket, or pending I/O is in flight." Source: https://developers.cloudflare.com/durable-objects/platform/limits/.

Inference (not stated in any source): the D1 binding goes through a service-binding style `Fetcher`, so a pending D1 call is likely classified like a "service binding request", which is on the list. Nothing confirms it. Separately, while an RPC method or alarm handler is itself running, the object is active because an event is in flight (limits page quote above); the flag only matters for work that outlives the event, such as an un-awaited promise or a `waitUntil`.

Dates: 2026-08-01 plus the flag and any date on or after 2026-10-01 give the same documented behaviour. The flag exists only to bring the later default forward, so no difference between the two cases is documented.

Unknown, with the staging measurement:

- Does a pending D1 call alone (no `waitUntil`, no event in flight) hold the object past idle eviction (70-140 s per the lifecycle page)? Measurement on the staging Worker: a DO method records a random in-memory instance id and the constructor-run count, returns immediately, and leaves an un-awaited chain of about 20 sequential D1 queries of roughly 10 s each (a recursive CTE; the single-query limit is 30 s per the D1 limits page), writing its progress to a D1 row. After about 200 s read the instance id. Same id and progress complete means D1 I/O held the object; a new id means it did not. Run it with the flag (current config), with `durable_object_io_tasks_do_not_prevent_eviction`, and with `compatibility_date` 2026-10-01 and no flag. Add a control with the loop inside `ctx.waitUntil`.

## 2. D1 "1000 queries per invocation" in a DO RPC method, an alarm and a Workflow step

Facts:

- D1 limits: "Queries per Worker invocation (read subrequest limits): 1000 (Workers Paid) / 50 (Free)". "The Queries per Worker invocation limit is an exception: a `db.batch()` call counts as a single query against it, not one query per statement. For example, a batch containing 2,000 statements executes in a single Worker invocation, while issuing 2,000 individual queries in one invocation fails with `Too many API requests by single Worker invocation`." The page does not define "invocation" and does not mention Durable Objects (as callers), alarms or Workflows. Source: https://developers.cloudflare.com/d1/platform/limits/ (modified 2026-11-30).
- Workers limits, Subrequests: "A subrequest is any request a Worker makes using the Fetch API or to Cloudflare services like R2, KV, or D1." Table: "Subrequests per invocation: 50 (Free), 10,000 up to 10M (Paid)"; "Subrequests to internal services: 1,000 (Free), Matches configured limit, default 10,000 (Paid)". The limit can be set with `limits.subrequests`. Durable Objects, alarms and Workflows are not mentioned in that section. Source: https://developers.cloudflare.com/workers/platform/limits/ (modified 2026-11-25).
- Wrangler `limits.subrequests`: "The maximum number of subrequests allowed per invocation ... defaults to 50 for free accounts and 10,000 for paid accounts ... paid account maximum is 10,000,000." Source: https://developers.cloudflare.com/workers/wrangler/configuration/ (section `limits`).
- Workflows limits: "Maximum number of subrequests per Workflow instance: 50/request, 10,000/request (default), configurable up to 10 million". The row label says per instance and the values say per request, so the scope is ambiguous. The text then says a subrequest includes "requests to other Cloudflare services like R2, KV, or D1", the error is `Error: Too many subrequests.`, and "Workers on the free plan remain limited to 50 external subrequests and 1,000 subrequests to Cloudflare services per invocation." Source: https://developers.cloudflare.com/workflows/reference/limits/ (modified 2026-11-10; the "Increasing Workflow subrequest limits" section).
- The DO limits page has no per-invocation subrequest figure; it says Workers limits also apply. Source: https://developers.cloudflare.com/durable-objects/platform/limits/.
- The counter is not in the open workerd source: a search for `Too many subrequests`, `Too many API requests` and subrequest limit symbols found nothing.

Conflict between primary sources: 1000 (D1 page) against a default of 10,000 (Workers page, Wrangler reference, Workflows page) for D1 calls on Workers Paid. The docs do not say which one applies to a D1 binding call.

What the docs do not say, so unknown: whether the unit is per DO invocation (one RPC call, one alarm run), per caller Worker invocation (the counter follows the incoming request through RPC), or per Workflow step or instance. The Workflows page's own wording points to per instance or per request ambiguity. No `limits.subrequests` is set in `apps/api/wrangler.jsonc`.

Staging measurement that settles it (each a Worker deployed with no `limits.subrequests`, D1 binding `SELECT 1`, sequential, counting successes until the first error and logging the error text):

1. One DO RPC method issuing 1100 individual queries: failure at about 1000 means the 1000 limit applies inside a DO invocation; no failure means 10,000 or no limit.
2. Two RPC calls to the same DO from one caller request, 600 queries each: a failure on the second call means the count follows the caller Worker invocation.
3. Two RPC calls from two separate caller requests: if (2) failed but this passes, the unit is the caller invocation.
4. An alarm handler issuing 1100 queries, then a second alarm after it for the same total: shows per alarm run.
5. A Workflow with two steps of 600 queries and a variant with one step of 1100 queries; also a step that only calls a DO RPC method which issues the 1100 queries (shows whether the DO's queries count against the step).
6. Repeat the first case with `limits.subrequests` set to 150 to see whether the setting governs D1 calls.

Our code relevance (inference from the earlier doc): `revalueUser` issues several D1 calls per account, so a large history can pass 1000 individual calls; the safe design under uncertainty is to batch (`db.batch()` is one query for this limit) or to make each alarm run or step handle a bounded number of accounts.

## 3. Time-outs for queued calls, gates, `blockConcurrencyWhile`, alarms, Workflows

### 3.1 Calls queued behind an in-object promise queue (`#serial`)

Facts:

- The queue is application code: the platform sees a pending RPC call that awaits a JS promise. The documented limits for a DO RPC call are "No hard limit while the caller stays connected to the Durable Object" for wall time, and CPU resets to 30 s (configurable) per incoming request. Source: https://developers.cloudflare.com/durable-objects/platform/limits/ (wall time by invocation type; footnotes 4 and 7).
- CPU is active processing only, so waiting in the queue does not consume it. Same page ("CPU time is active processing time").
- Overload: "A Durable Object that receives too many requests will, after attempting to queue them, return an overloaded error to the caller." There is a soft limit of 1,000 requests per second per object. No queue timeout is stated. Same page.
- Error handling: infrastructure exceptions include "too many requests being queued due to slow or excessive I/O (external API calls or storage operations) within an individual Durable Object", some with `.remote` set when memory or CPU limits are exceeded; errors with `.overloaded` "should not be retried". Source: https://developers.cloudflare.com/durable-objects/best-practices/error-handling/ (modified 2026-11-18).
- workerd has an error text "Durable Object is overloaded. Too many requests queued." in a hibernation-manager test only; the closed edge decides when it fires. Source: https://github.com/cloudflare/workerd/blob/cf5c5f4ba246ebc29223c6c838b7f28cb1a08033/src/workerd/io/hibernation-manager-test.c++ (line 152).

Unknown: the number of queued calls or the queue duration at which the overloaded error appears, and whether a call waiting on a user promise for tens of seconds is ever failed by the platform. Measurement: a DO with a `#serial` task that sleeps 120 s on D1 waits (or a `setTimeout`), then fire 50, 500 and 1500 RPC calls into the queue from a test Worker; record the count and elapsed time of the first overloaded error, and whether any call fails with a time-out while only waiting.

### 3.2 Input and output gates

Facts:

- "Input gates only protect during storage operations. Non-storage I/O like `fetch()` or writing to R2 allows other requests to interleave." "Output gates hold outgoing network messages (responses, fetch requests) until pending storage writes complete." Source: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/ ("Understand how input and output gates work").
- workerd: an input gate lock has no timeout; the `OutputGate::Hooks::makeTimeoutPromise()` hook "Optionally make a promise ... to implement a timeout", and its default is `kj::NEVER_DONE`. The production hook is in closed code. Source: https://github.com/cloudflare/workerd/blob/cf5c5f4ba246ebc29223c6c838b7f28cb1a08033/src/workerd/io/io-gate.h (lines 262-272).

Inference: D1 is not DO storage, so a D1 await does not hold the input gate (as the previous doc concluded). A D1 call issued after a `ctx.storage` write in the same turn would be held by the output gate until the write commits (the page names "fetch requests"; D1 is not named).

Unknown: whether an output gate times out in production when storage writes hang. Not relevant to a D1-only revalue; no measurement proposed.

### 3.3 `blockConcurrencyWhile`

Facts:

- "To help mitigate deadlocks there is a 30 second timeout applied when executing the callback. If this timeout is exceeded, the Durable Object will be reset." A callback that throws also resets the object. Source: https://developers.cloudflare.com/durable-objects/api/state/ (`blockConcurrencyWhile`).
- workerd confirms it: "Arrange to time out if the critical section runs more than 30 seconds, so that objects won't be hung forever", throwing an OVERLOADED exception "A call to blockConcurrencyWhile() in a Durable Object waited for too long. The call was canceled and the Durable Object was reset." Nesting depth is capped at 64. Source: https://github.com/cloudflare/workerd/blob/cf5c5f4ba246ebc29223c6c838b7f28cb1a08033/src/workerd/io/io-context.h (lines 52-53, 2388-2431).
- The timeout covers the callback run time, not the time other events wait for it. Whether a queued event waiting for the gate has its own time-out is not stated (same as 3.1).
- The rules page calls it an anti-pattern for regular request handling ("reduces throughput"). Source: rules-of-durable-objects page above.

So a revalue lasting more than 30 s cannot run inside `blockConcurrencyWhile`.

### 3.4 Alarms

Facts (https://developers.cloudflare.com/durable-objects/api/alarms/ unless noted):

- "Alarms have guaranteed at-least-once execution and are retried automatically when the `alarm()` handler throws." "Retries are performed using exponential backoff starting at a 2 second delay from the first failure with up to 6 retries allowed." Retries happen only "if the method fails with an uncaught exception".
- "Only one instance of `alarm()` will ever run at a given time per Durable Object instance." A DO schedules "a single alarm at a time"; `setAlarm` overrides an existing one. The page recommends catching exceptions in the handler and scheduling a new alarm before returning, because "a bug in your code that goes unfixed for hours can exhaust the limited number of retries".
- "If an unexpected error terminates the Durable Object, the `alarm()` handler may be re-instantiated on another machine."
- `getAlarm()` inside the handler returns `null` unless `setAlarm` was called since the handler started; `deleteAlarm()` inside the handler "may prevent retries on a best-effort basis, but is not guaranteed".
- "In rare cases, alarms may fire more than once. Your `alarm()` handler should be safe to run multiple times." Source: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/ ("Make alarm handlers idempotent").
- Wall time: "Alarm handler invocations have a maximum wall time of 15 minutes." CPU: "the maximum CPU time per Durable Objects invocation (HTTP request, WebSocket message, or Alarm) is set to 30 seconds" by default, raised with `limits.cpu_ms` up to 5 minutes for SQLite-backed objects. Sources: https://developers.cloudflare.com/workers/platform/limits/ (wall time by invocation type) and https://developers.cloudflare.com/durable-objects/platform/limits/.

Unknown: what happens to a handler that reaches 15 minutes of wall time or the CPU limit (retry or not, and whether it counts as one of the 6 retries). The earlier doc already notes the CPU-limit consequence is only "heightened chance the object is evicted and reset". Measurement: an alarm handler that loops on D1 waits for 16 minutes (progress row updated every 30 s), and one that burns CPU past `cpu_ms`; record whether the alarm re-fires, after what delay, and the retry count.

### 3.5 Workflows

Facts:

- Default step config: `retries: { limit: 5, delay: 10000, backoff: "exponential" }, timeout: "10 minutes"`; the timeout is per attempt; the retry limit can be raised to 10,000. Source: https://developers.cloudflare.com/workflows/build/sleeping-and-retrying/ ("Retry steps").
- Wall time per step: unlimited, subject to the CPU limit; CPU per step 30 s default on Paid, configurable up to 5 min; steps per Workflow 10,000 default, up to 25,000; non-stream step result 1 MiB; persisted state 1 GB. Source: https://developers.cloudflare.com/workflows/reference/limits/.
- "Because a step might be retried multiple times, your steps should (ideally) be idempotent." "Code outside of a `step.do` can run more than once for the same instance, so run your queries inside steps." Workflows "saves the result of `step.do`". Source: https://developers.cloudflare.com/workflows/build/rules-of-workflows/.
- An uncaught error that is not handled ends the instance in an `Errored` state (stated for `step.sleepUntil` on the sleeping-and-retrying page above).

Unknown: an explicit "at-least-once" or "exactly-once" statement for a step's side effects; the docs only say a step may be retried and its persisted result is reused. Whether a step's wall time is capped by the 10 min `timeout` default only (yes by the config above) or also by an undocumented platform limit; whether a DO RPC call made inside a step is cancelled when the step attempt times out (the DO method keeps running per the earlier doc and `rpc_dispose_cancels_call` text, but this was not tested for steps). Measurement: a step that calls a `LedgerDO` RPC method running 12 minutes with the default timeout; record the attempt count, whether the DO method ran twice, and whether results are written twice.

## Summary for #147 (facts only; no decision)

- Fact: a `waitUntil` promise and an alarm handler in flight are documented ways to hold a DO; a bare pending D1 call is not documented either way.
- Fact: `blockConcurrencyWhile` cannot hold a long revalue (30 s, then reset); alarms give 15 min wall time with retries and at-least-once delivery; Workflow steps give unlimited wall time with a 10 min per-attempt default timeout and retries.
- Fact: with the per-invocation D1 count undefined for all three, the only documented way to avoid it is `db.batch()` (counts as one) or smaller units of work.
- Fact: alarm and step retries mean the revalue code must be idempotent and persist progress incrementally (alarm handler "should be safe to run multiple times"; steps "should (ideally) be idempotent").

## What remains unknown (all need staging runs; nothing here was run)

1. Whether a bare pending D1 call blocks DO eviction (section 1).
2. How the 1000 D1 query limit is counted in a DO RPC method, an alarm and a Workflow step, and whether it is 1000 or 10,000 (section 2).
3. The queue depth or duration at which calls waiting in a DO fail (3.1).
4. Behaviour at 15 minutes of alarm wall time or at the CPU limit in an alarm (3.4).
5. Duplicate side effects when a Workflow step times out while a DO method it called keeps running (3.5).
