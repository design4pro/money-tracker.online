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
- Q9 saving the current currency after the last change is done answers 200 with the status and starts nothing:
  accepted; round 3 Q1 settles the case with no record at all.
- Q10 a progress bar in the settings card plus a non-blocking app-wide Alert under `_app`, with Try again on failure:
  accepted, confirmed by the prototype review (round 4).
- Q11 poll `GET /settings` every 2 s only while running, paused while the page is hidden; `router.invalidate()` once
  on done; the summary only for the change just watched: accepted, confirmed by the prototype review (round 4).
- Q12 totals as they are, plus "Totals may be off until every account is converted.": accepted, confirmed by the
  prototype review (round 4).
- Q13 the 7 API tests with `runDurableObjectAlarm`, the resume-first unit test, the e2e update: accepted.
  The 7 API tests: (1) resume after a reset from `accountsDone = k` equals a revalue from scratch; (2) a repeated
  account step gives identical values; (3) writes to revalued and not-yet-revalued accounts between runs end equal to
  a revalue from scratch; (4) D1 calls per alarm run stay bounded; (5) a newer change restarts the revalue; (6) a
  failure ends as `failed` and saving the same currency retries it; (7) the Q1 drop rule.
- Q14 remove `LedgerDO.revalue()`, `revalueUser` and the old `changeBaseCurrency` result in the same PR; web
  `ChangeResult` moves to the status shape. (auto-accepted)

Round 3 (recorded in ADR-0004 and GLOSSARY.md):

- Q1 with no record in `LedgerDO`, saving the stored currency starts a full change and answers 202; with a recorded
  `done` change, the same currency answers 200 and starts nothing: accepted ("No record -> start").
- Q2 `PUT /settings` answers 202 whenever the returned state is `running`; 200 when nothing starts; 409
  `base_currency_locked_by_budget` and 422 for an unknown currency as today; a failed D1 batch throws to the global
  500 `internal_error`. (auto-accepted)
- Q3 with no accounts the change finishes as `done` within the same task: 200, `accountsDone` 0, `accountsTotal` 0,
  no alarm. (auto-accepted)
- Q4 one JSON log line per event, `msg: 'base_currency_change'`, `event` one of `started`, `account_failed`,
  `failed`, `done`, `dropped`, with the user id and never the email; the cause only on failures: accepted ("Include
  user id").
- Q5 a light `LedgerDO` status RPC on every `GET /settings`. (auto-accepted)
- Q6 `startedAt` (ISO) in `baseCurrencyChange` and in the 202 body; a stale step stops if the record names a different
  change. (auto-accepted)

Round 4, prototype review of round 2 Q10 to Q12 (prototype on `prototype/base-currency-progress`, screenshots in
`docs/prototype/base-currency-progress/`, code in `apps/web/src/components/prototype/base-currency-change.tsx`):

- The app-wide alert is hidden on the Settings page; the settings card is the only progress display there: accepted
  ("Hide on Settings").
- The failed settings card offers "Try again" as its only action; "Save" comes back once the user selects a different
  currency: accepted ("Try again only").
- Other tabs and devices learn of a change through the `_app` loader's `GET /settings` on navigation, and the 2 s
  polling starts from there; no idle polling: accepted ("Read on navigation").
- Totals keep the single sentence "Totals may be off until every account is converted.", with no extra marker in the
  sidebar: accepted ("Notice only").
- The running count is not an `aria-live` region; the Progress bar carries `aria-valuetext`, and only start, done and
  failed are announced. (auto-accepted)
- The settings card description reads "in the background, one account at a time". (auto-accepted)
- The status `error` code maps to plain-words copy, per DESIGN.md "API errors in plain words". (auto-accepted)

Constraints that follow from these (not asked):

- An account step and the change request are both `#serial` tasks, so a step reads the record when it runs and stops
  if the record now names another change; a stale step or alarm run never saves progress into a newer record.
- `skipped` and `accountsDone` are saved in the same storage write after an account, so a repeated account step
  counts its skipped values once.
- A restore during a running change replaces the saved currency; the alarm then finds D1 and the record differ and
  drops the record, logging `dropped`.
- "Same change" means the same currency and the same `startedAt`; a restart for the same currency after a failure gets
  a new `startedAt`.
- A fresh user with no accounts gets 200 and `done` from `PUT /settings`, so the e2e helpers that set the base
  currency and go straight on to create accounts keep working.
- A poll that fails (network or 5xx) changes nothing on screen; the next 2 s tick asks again while the last known state
  is `running`.
- "Try again" in the alert or the card sends `PUT /settings` with the change's currency, which restarts a failed
  change (round 1 Q6).

## Rejected options

- One awaited task with every write queued behind it (ADR-0003): lost on reset, everything waits for the whole ledger.
- A Workflow whose steps call `LedgerDO`: a second deployment unit; a timed-out step can overlap the DO call it made.
- A gate on writes during the change (423 or queue-behind).
- Status in a D1 table (needs a migration).
- 409 for a second change while one runs.
- D1 save before the storage record (a reset between leaves a saved currency nobody revalues).
- The whole revalue in one alarm run (undocumented D1 query limit; a run that dies repeats every account).
- Accounts created during a change joining it (they are priced in the new currency already).
- Saving the stored currency with no record answering 200 (would strand users whose ADR-0003 revalue failed).
- Polling while idle to spot changes started on another device (the `_app` loader reads the status on navigation).
- A sidebar marker on totals while a change runs (the notice sentence is enough).
- An `aria-live` running count (announces every account).

## Shared language

`GLOSSARY.md`: Base currency, Ref amount, Revalue, Base currency change (running, failed, done; a newer change
replaces a running one; saving the same currency retries a failed change or starts one when none is on record).
In the code and API: the change record, an account step, an alarm run, `baseCurrencyChange`.

## Open frontier

Empty after round 4. Ready for `spec-writer`.

Size: one session, short-mode plan (`docs/plans/base-currency-async-revalue.md`), one PR. The 202 contract and the
web form that reads it must ship together, since merging to `develop` deploys staging; the work stays inside
`LedgerDO`, the settings route, the settings form and `_app`, with a prototype to copy the UI from. If the session
runs short, the seam is: API with the settings card first, then the app-wide alert and navigation pickup.

## Rounds

### Round 1

Asked: Q1 to Q7 above.

Answers: see Decisions, round 1.

### Round 2

Asked: Q1 to Q14 above.

Answers: see Decisions, round 2.

### Round 3

Asked: Q1 to Q6 above.

Answers: see Decisions, round 3.

### Round 4

Prototype review of round 2 Q10 to Q12, plus UI details from the prototype.

Answers: see Decisions, round 4. Frontier empty.
