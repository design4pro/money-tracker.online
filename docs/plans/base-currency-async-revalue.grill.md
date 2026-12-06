# Grill: base currency change answers 202, stores its status and resumes its revalue

Issue: https://github.com/design4pro/money-tracker.online/issues/147. Branch: `feat/base-currency-async-revalue`.
ADR-0004 (`docs/adr/0004-base-currency-change-revalued-per-account-by-alarm.md`) supersedes ADR-0003.

## Facts found (not decisions)

- `PUT /settings` (`apps/api/src/routes/currencies.ts`) awaits `LedgerDO.changeBaseCurrency`, which runs
  `changeBaseCurrency` (`apps/api/src/lib/base-currency.ts`) in `#serial`: budget check (409
  `base_currency_locked_by_budget`), write `user_settings.base_currency_code` (with budget amounts cleared in one batch
  when asked), then `revalueUser`. Failure answers 500 `revalue_failed`; the setting stays saved.
- `revalueUser` (`apps/api/src/lib/revalue.ts`) loads every account and transaction of the user up front, then calls
  `applyRevalue` (`packages/ledger/src/revalue.ts`) once per account. `applyRevalue` per account: one batch of
  `ref_amount` updates, one compare-and-set `UPDATE accounts` on `version`, then `rebuildBalances`. It is not atomic
  per account, but it recomputes everything from source amounts, so re-running it on an account is idempotent.
- Both legs of a transfer take the value of the source (expense) leg, looked up across accounts.
- `LedgerDO.revalue()` has no caller left in `apps/api/src`.
- `LedgerDO` is a SQLite-backed class (`new_sqlite_classes` in `apps/api/wrangler.jsonc`); it uses no `ctx.storage`
  and no alarm today. `wrangler.jsonc` sets `durable_object_io_tasks_prevent_eviction` and `limits.cpu_ms` 300000 for
  ADR-0003; compatibility date 2026-08-01.
- The web settings form (`apps/web/src/components/base-currency-form.tsx`) awaits the PUT, shows "Saved.", a skipped
  count warning, and on `revalue_failed` tells the user to save again. Settings are loaded in the `_app` route loader
  (`apps/web/src/routes/_app.tsx`), so every page under `_app` has them. The web app has no polling anywhere today.
- Upstream (`legacy/moneymatter/packages/frontend/src/composable/use-base-currency-change-status.ts`,
  `components/common/base-currency-change-overlay.vue`): a status with `state` queued/running/completed/failed,
  `jobId` and a `step`; polling is the guarantee and SSE a bonus; a blocking overlay on every screen, a "taking long"
  note, an "unreachable" escape hatch, and a cache wipe and reload on completion.
- Platform facts (`docs/research/do-long-call-followups.md`): no source says a bare pending D1 call blocks eviction;
  a `waitUntil` promise or an in-flight alarm handler does, whatever it awaits. The D1 query limit inside a DO, an
  alarm or a Workflow step is undocumented (1000 or 10,000, unit undefined); `db.batch()` counts as one.
  `blockConcurrencyWhile` times out at 30 s and resets the object. Alarms: at-least-once, retried on an uncaught throw
  with backoff from 2 s up to 6 retries, one handler at a time, 15 min wall time, CPU per run as `limits.cpu_ms`.
- One account step today (`applyRevalue` plus `rebuildBalances`) is about 7 D1 calls whatever the number of
  transactions (`readAccount`, select rows, one update batch, CAS update, two reads and one batch in the rebuild),
  plus the rate loads in `refConverterFor`, which `revalueUser` does once for the whole user.
- `revalueUser` reads every account and transaction up front; with interleaving, a step has to read its account's
  rows when it runs. A transfer's income leg takes the source leg's own-currency amount, never its ref amount, so the
  order in which accounts are revalued does not matter.
- Tests run on `@cloudflare/vitest-pool-workers` 0.23.0, which has `runInDurableObject` and `runDurableObjectAlarm`;
  `apps/api/vitest.config.ts` strips `durable_object_io_tasks_prevent_eviction` from the tested config because the
  bundled workerd refuses it.
- Web: `apps/web/src/components/ui` has `progress`, `alert` and `sonner`; DESIGN.md requires every progress bar to
  print its figure as text.
- `LedgerDO.deleteAccount` wipes the user's D1 data; nothing clears DO storage today because none is used.
- `restoreBackup` writes `user_settings` (the backup's base currency) in its batch, and only runs for a user with no
  accounts and no transactions.
- E2E helpers (`apps/web/e2e/api.ts` `setBaseCurrency`, `a11y.spec.ts`, `sidebar-resize.spec.ts`) set the base
  currency of a fresh user with `PUT /settings` and go straight on to create accounts.
- Unhandled errors answer 500 `{ error: 'internal_error' }` through `apps/api/src/lib/errors.ts`. Workers Logs are on
  (`observability.enabled` in `apps/api/wrangler.jsonc`); API logging today is a few plain `console.error` lines.
- Production runs at `app.money-tracker.online`. Users whose revalue failed under ADR-0003, or whose revalue was cut
  by a reset or a deploy, have the new currency saved and no record in `LedgerDO` storage; the web form told them to
  save again.

## Decisions

Round 1 (recorded in ADR-0004 and GLOSSARY.md):

- Q1 202 after save: accepted. 409 `base_currency_locked_by_budget` stays synchronous. Inside `LedgerDO` one D1 batch
  saves the base currency and clears budget amounts if asked, the change is recorded as running, and the request
  answers 202 with the status.
- Q2 `LedgerDO` alarm, not a Workflow: accepted. The alarm re-arms itself until every account is done.
- Q3 state in `LedgerDO` SQLite storage, no D1 migration: accepted. Status is read through a light RPC that does not
  queue behind `#serial`.
- Q4 interleave per account: accepted ("Interleave per account"). Each account step is its own `#serial` task, with
  no gate and no 423; writes never wait for the whole revalue. After a reset, the resume goes first in the queue.
  Supersedes ADR-0003's rule that every write waits.
- Q5 status is a nullable `baseCurrencyChange` field on `GET /settings`: `{ state: 'running'|'failed'|'done',
  baseCurrencyCode, accountsDone, accountsTotal, skipped }`; the 202 returns the same object; `done` stays until the
  next change. (auto-accepted)
- Q6 newest change wins: accepted. A different currency restarts from the first account; the same currency while
  running returns the current status; the same currency after a failure restarts. No 409 for a change in progress.
- Q7 a failing step retries automatically with backoff, then `failed` with progress and the error; the user retries
  by saving the same currency again; no new route. (auto-accepted)

Round 2 (recorded in ADR-0004 and GLOSSARY.md):

- Q1 the storage record first (currency, `running`, account ids), then the D1 batch, then 202; if the D1 batch throws,
  delete the record and answer 500; the alarm compares D1 with the record and carries on or drops it: accepted.
- Q2 at most 25 accounts per alarm run, each its own `#serial` task, progress saved after each account, then
  `setAlarm(now)`; no work in `blockConcurrencyWhile`: accepted.
- Q3 the constructor's `blockConcurrencyWhile` only reads the record and puts the next step at the head of `#tail`
  without awaiting it: accepted.
- Q4 the account id list is fixed in storage at the start; accounts created later are skipped, removed ones count as
  done; each step reads fresh rows and rates: accepted.
- Q5 5 attempts per account with backoff 2, 4, 8, 16, 32 s, then `failed` with `error: 'revalue_failed'`; the cause
  goes to the log only; the platform alarm retries are a backstop: accepted.
- Q6 remove `ctx.waitUntil`; keep `durable_object_io_tasks_prevent_eviction` and `cpu_ms` 300000; update the
  `wrangler.jsonc` comments to ADR-0004: accepted.
- Q7 nothing blocks implementation; one staging run is recorded in the PR; the rest becomes one `ready-for-human`
  follow-up issue. (auto-accepted)
- Q8 `deleteAccount` also deletes the `LedgerDO` alarm and storage: accepted.
- Q9 saving the current currency with no change running, or the last one done, answers 200 with the status and
  starts nothing: accepted (round 3 Q1 asks about the case with no record at all).
- Q10 a progress bar in the settings card plus a non-blocking app-wide Alert under `_app`, with Try again on failure:
  accepted, pending the review of the `prototype/base-currency-progress` prototype.
- Q11 poll `GET /settings` every 2 s only while running, paused while the page is hidden; `router.invalidate()` once
  on done; the summary only for the change just watched: accepted, pending the prototype.
- Q12 totals as they are, plus "Totals may be off until every account is converted.": accepted, pending the
  prototype.
- Q13 the 7 API tests with `runDurableObjectAlarm`, the resume-first unit test, the e2e update: accepted.
- Q14 remove `LedgerDO.revalue()`, `revalueUser` and the old `changeBaseCurrency` result in the same PR; web
  `ChangeResult` moves to the status shape. (auto-accepted)

Constraints that follow from these (not asked):

- An account step and the change request are both `#serial` tasks, so a step reads the record when it runs and stops
  if the record now names another change; a stale step or alarm run never saves progress into a newer record.
- `skipped` and `accountsDone` are saved in the same storage write after an account, so a repeated account step
  counts its skipped values once.
- A restore during a running change replaces the saved currency; the alarm then finds D1 and the record differ and
  drops the record.

## Rejected options

- One awaited task with every write queued behind it (ADR-0003): lost on reset, everything waits for the whole ledger.
- A Workflow whose steps call `LedgerDO`: a second deployment unit; a timed-out step can overlap the DO call it made.
- A gate on writes during the change (423 or queue-behind).
- Status in a D1 table (needs a migration).
- 409 for a second change while one runs.
- D1 save before the storage record (a reset between leaves a saved currency nobody revalues).
- The whole revalue in one alarm run (undocumented D1 query limit; a run that dies repeats every account).
- Accounts created during a change joining it (they are priced in the new currency already).

## Open frontier

Round 3 (asked): Q1 saving the stored currency with no record, Q2 status codes of `PUT /settings`, Q3 a change with
no accounts, Q4 log lines, Q5 `GET /settings` asking `LedgerDO` on every load, Q6 telling changes apart in the status.

Waiting outside the grill: the review of `prototype/base-currency-progress` (round 2 Q10 to Q12).

Inconsistency found in round 2: Q9 starts nothing when the stored currency is saved with no change running, but users
whose revalue failed or was cut under ADR-0003 have no record, and saving again was their only retry (round 3 Q1).

## Rounds

### Round 1

Asked: Q1 to Q7 above.

Answers: see Decisions, round 1.

### Round 2

Asked: Q1 to Q14 above.

Answers: see Decisions, round 2.

### Round 3

Asked: Q1 to Q6 above.
