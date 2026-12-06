# Grill: base currency change answers 202, stores its status and resumes its revalue

Issue: https://github.com/design4pro/money-tracker.online/issues/147. Branch: `feat/base-currency-async-revalue`.
Supersedes ADR-0003 once decided.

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
- Open platform facts are with the scout (`docs/research/do-long-call-followups.md`, pending): whether pending D1 I/O
  keeps a DO alive on our compatibility date, how D1's 1000-query limit is counted inside a DO RPC or alarm, and
  whether queued calls inside a DO can time out.

## Decisions

None yet.

## Rejected options

None yet.

## Open frontier

Round 1 (asked): Q1 response contract, Q2 alarm or Workflow, Q3 where the change state lives, Q4 ledger writes
during a revalue, Q5 status shape on the API, Q6 a second change while one runs, Q7 failure and retry.

Waiting on later rounds:

- How much one alarm invocation does (all accounts, or a budget of accounts, then re-arm). Needs the scout's answers
  on the 1000-query count and on D1 I/O keeping the object alive; depends on Q2.
- Whether `durable_object_io_tasks_prevent_eviction`, `limits.cpu_ms` and the `ctx.waitUntil` call stay. Needs the
  scout; depends on Q2.
- Web UI: where the progress shows (settings card only, an app-wide banner, or a blocking overlay like upstream),
  polling interval and when it stops, the failed state and its retry control, refreshing page data on completion.
  Depends on Q4 and Q5.
- What reports and totals show while accounts are half revalued. Depends on Q4.
- Proof: unit tests for resume after a reset and for interleaved writes, the staging run. Depends on Q2 and Q4.
- ADR-0004 superseding ADR-0003, glossary changes to **Base currency change** and **Revalue**. After Q1 to Q4.

## Rounds

### Round 1

Asked: Q1 to Q7 above.
