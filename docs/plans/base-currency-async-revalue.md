# Base currency change: 202, a stored status, and an alarm that revalues one account at a time

Issue: #147. Branch: `feat/base-currency-async-revalue`, PR into `develop`. One session, one PR.
Decisions: ADR-0004 (supersedes ADR-0003), `docs/plans/base-currency-async-revalue.grill.md` (rounds 1 to 4, all kept),
GLOSSARY **Base currency change** and **Revalue**, `docs/research/do-long-call-followups.md`. UI from the prototype on
`prototype/base-currency-progress` (do not merge that branch; copy the UI, drop the fake server and `PrototypePanel`).
Rules: money stays TEXT decimals through big.js; every ledger write goes through `LedgerDO`; no D1 migration (the
change record lives in `LedgerDO` storage); shadcn/ui only (`progress`, `alert`, `button` already exist); strings in `en`.

## Goal

Saving a new base currency answers at once. The ledger is revalued account by account in the background, the user keeps
working, a reset or deploy never loses the revalue, and the user sees progress in the settings card and, on other pages,
in a non-blocking alert, with "Try again" when it failed.

## Shapes

`LedgerDO` storage, key `baseCurrencyChange` (`ctx.storage.get/put`), type `ChangeRecord` in `apps/api/src/lib/base-currency.ts`:

```ts
interface ChangeRecord {
  baseCurrencyCode: string;
  startedAt: string; // ISO; code + startedAt identify the change
  state: 'running' | 'failed' | 'done';
  accountIds: string[]; // the user's accounts at the start, ORDER BY id; fixed for the change
  accountsDone: number; // also the index of the next account
  skipped: number; // saved in the same put as accountsDone
  attempts: number; // failed tries of accountIds[accountsDone]; 0 after a success
  error?: 'revalue_failed';
}
```

Status, `BaseCurrencyChangeDto` in `packages/shared/src/index.ts`, built by `statusOf(record)`:
`{ state, baseCurrencyCode, startedAt, accountsDone, accountsTotal: accountIds.length, skipped, error? }`.
`SettingsDto` gains `baseCurrencyChange: BaseCurrencyChangeDto | null`. `PUT /settings` answers this object as its body.

## Algorithm

**Start**, `LedgerDO.changeBaseCurrency({ baseCurrencyCode, clearBudgetAmounts })`, one `#serial` task, no `waitUntil`:

1. Read `stored` (`user_settings.base_currency_code`) and the record.
2. If `code !== stored` and not `clearBudgetAmounts`: count own budget amounts; > 0 returns `{ ok: false, error: 'base_currency_locked_by_budget', count }`.
3. If `code === stored` and the record names the same currency: `running` returns `{ ok: true, status }` (202);
   `done` returns it and starts nothing (200); `failed` restarts. No record, or a record for another currency, starts.
4. Start: select the user's account ids; `put` a new record (`startedAt` now; `state` `running`, or `done` with no
   accounts; counters 0); if running, `setAlarm(Date.now())` in the same task (ADR-0004: record and alarm first). The
   alarm's step queues on `#serial` behind this task, so it never runs before the D1 save.
5. One D1 batch: save the currency, and delete own budget amounts when asked. If it throws: put the previous
   record back and, when it was `running`, set its alarm again (otherwise `deleteAlarm()`); with no previous record
   `delete` the record and `deleteAlarm()`; then rethrow (the global handler answers 500 `internal_error`).
6. Log `started` (and `done` when there were no accounts). Return the status.

**Constructor**: `ctx.blockConcurrencyWhile` only reads the record; if `running` and `attempts` is 0, it assigns
`this.#serial(() => this.#step(id))` (with a `.catch` so nothing is unhandled) without awaiting it, so after a reset the
step is the head of `#tail` and goes before any write that arrives. With `attempts > 0` the change waits on a backoff
and its alarm runs the next step.

**Alarm run**, `async alarm()`: read the record's identity; up to 25 times `await this.#serial(() => this.#step(id))`,
stopping at the first outcome other than `continue`. It never throws (the platform retries are only a backstop).

**Account step**, `#step({ baseCurrencyCode, startedAt })`, always inside `#serial`; every storage write and alarm call
happens after the identity check, in the same task:

1. Read the record. Missing, another code or `startedAt`, or not `running`: return `stopped` and write nothing (stale rule).
2. `revalueAccount(db, d1, userId, accountIds[accountsDone], baseCurrencyCode)`. Its first read is the base currency in
   D1; if it differs from the record it returns `dropped` before writing anything.
3. `dropped` (drop rule; a failed batch or a restore replaced the currency): `delete` the record, `deleteAlarm()`, log
   `dropped`, return `stopped`.
4. Throws: `attempts + 1`. Up to 5 retries: `put` it, `setAlarm(now + 2000 * 2 ** (attempts - 1))` (2, 4, 8, 16, 32 s),
   log `account_failed` with the cause, return `stopped`. On the next failure: `put` `state: 'failed'`,
   `error: 'revalue_failed'`, `deleteAlarm()`, log `failed` with the cause, return `stopped`.
5. Success (a removed account returns `{ skipped: 0 }`): one `put` with `accountsDone + 1`, `skipped + n`, `attempts: 0`.
   Last account: `state: 'done'`, `deleteAlarm()`, log `done`, return `stopped`. Otherwise `setAlarm(Date.now())`
   (re-arms the next run), return `continue`.

Export the backoff (`STEP_BACKOFF_MS`) and the run size (`ACCOUNTS_PER_RUN = 25`) so tests read them.

`revalueAccount` (`apps/api/src/lib/revalue.ts`, replaces `revalueUser`): read the base currency (via
`refConverterFor`), the account, its rows, and for its income transfer legs the source expense legs
(`transfer_id IN (...)`, any account); convert each source amount at the row's day as today; then `applyRevalue`. A
step's D1 calls stay constant in the number of transactions.

**Log**: `console.log(JSON.stringify({ msg: 'base_currency_change', event, userId, baseCurrencyCode, startedAt,
accountsDone, accountsTotal, cause? }))`; `cause` only on `account_failed` and `failed`; never the email.

**`deleteAccount`**: after `deleteUserData`, `ctx.storage.deleteAlarm()` then `ctx.storage.deleteAll()`. **`restoreBackup`**:
unchanged; the drop rule covers a restore during a change.

## Routes

- `GET /settings` adds `baseCurrencyChange: await LEDGER.getByName(userId).baseCurrencyChange()`. That RPC reads
  storage and returns `statusOf(record)` or `null`; it does not go through `#serial`.
- `PUT /settings`: 422 unknown currency (as today); 409 `{ error, count }`; otherwise the status as body with
  **202 when `state === 'running'`, else 200**. The `revalue_failed` 500 branch goes away.

## Web

New `apps/web/src/components/base-currency-change.tsx`, built from the prototype without the fake server:

- `BaseCurrencyChangeProvider({ initial })`: `status` from `initial` and resynced whenever the loader value changes
  (read on navigation); `start(code, clearBudgetAmounts?)` sends `PUT /api/settings` with `apiSend` and sets `status`
  from the body (409 rethrows to the form). While `running`: `apiGet<SettingsDto>('/api/settings')` every 2 s, paused
  while `document.hidden`, a failed poll changes nothing. On `running` to `done` or to `null` (dropped):
  `router.invalidate()` once; `finished = { skipped }` only for a change this tab started and only on `done`.
- `BaseCurrencyChangeAlert`: the prototype's running (`info`) and failed (`destructive`, "Try again" + "Settings")
  alerts; hidden on `/settings`; nothing while `done` or `null`.
- `changeErrorMessage(code)`: plain words for `revalue_failed`; never the raw code (DESIGN.md "API errors in plain words").

`base-currency-form.tsx`: uses the hook instead of its own PUT; drops `ChangeResult`, `saved`, `skipped` and the
`revalue_failed` branch. Description ends "in the background, one account at a time". Running: "Converting accounts to
X: n of m" printed plus `Progress` with `aria-label` and `aria-valuetext` (no `aria-live` count). Failed: destructive
alert with `changeErrorMessage`, "Try again" as the only button (the select is controlled; "Save" returns once another
currency is chosen). Both: "Totals may be off until every account is converted." A `role="status"` line announces only
start, "Saved." (+ the skipped warning from `finished`) and the failure. A 200 `done` answer shows "Saved.".

`_app.tsx`: the loader keeps `baseCurrencyChange` from `getSettingsFn()` (`null` on failure); `Shell` wraps in the
provider (also in `AppError`, with `null`) and renders `<BaseCurrencyChangeAlert />` first in `<main>`. No sidebar marker.

## Steps (one commit each)

1. `feat(api): revalue one account` - add `revalueAccount` next to `revalueUser`; port the query-budget and pricing
   tests in `apps/api/test/revalue-budget.test.ts` to it (constant calls for 30 and 365 days; same values).
2. `feat(shared): base currency change status` - `BaseCurrencyChangeDto`, `SettingsDto.baseCurrencyChange`.
3. `feat(api): base currency change by LedgerDO alarm` - `lib/base-currency.ts` (record, `statusOf`, start decision,
   backoff), `ledger-do.ts` (start, constructor, `alarm`, `#step`, status RPC, `deleteAccount`), `routes/currencies.ts`
   (codes above). Remove `LedgerDO.revalue()`, `revalueUser`, `RevalueResult`, the old `ChangeBaseCurrencyResult`
   success shape and `ctx.waitUntil`. `apps/api/wrangler.jsonc`: keep the flag and `cpu_ms` 300000 in both envs, point
   the comments at ADR-0004. Tests: all of "Tests" below plus the migrations listed there.
4. `feat(web): settings card shows the base currency change` - `base-currency-change.tsx` (provider, hook,
   `changeErrorMessage`) mounted by the settings page with its loader's status; the form; e2e update.
5. `feat(web): app-wide base currency change alert` - lift the provider to `_app` fed by its loader, the alert.
6. `docs`: `docs/cloudflare-port/PARITY.md` rows "Revalue after a base currency change" and "Lock on changes during
   revaluing" name ADR-0004 and describe 202 + per-account alarm, no lock, no 423; drop the #147 pointer.

**If the session runs short**: stop after step 4 and open the PR (the 202 contract and the card that reads it ship
together); steps 5 and 6 become a second PR on a new branch from `develop`.

## Tests

API, `apps/api/test/base-currency-change.test.ts` (new), on `@cloudflare/vitest-pool-workers` 0.23. Drive alarms with
`runDurableObjectAlarm(stub)` in a loop until it returns false; a test-run alarm may also fire on its own, which is
harmless because steps are idempotent and serialized. Use a fresh DO name per test (or `state.storage.deleteAll()` in
`beforeEach` via `runInDurableObject`). "From scratch" means the values a revalue of an untouched copy of the same
ledger gives (seed twice under two users, revalue one with no interference, compare every `ref_amount`,
`ref_initial_balance`, `ref_current_balance`, `ref_credit_limit` and `balances` row).

1. **Status codes**: 202 with the status body for a user with accounts; 200 `done`, `0/0`, `getAlarm()` null for no
   accounts; 409 with budget amounts; 422 unknown currency; 500 `internal_error` when the D1 batch throws (a trigger on
   `user_settings`) and no record left; when a change was running, a second currency whose batch throws puts the first
   change and its alarm back and it finishes equal to a revalue from scratch; same currency while running: 202 with the same `startedAt`; same currency after
   `done`: 200, nothing starts; stored currency with no record: 202. `GET /settings` returns `baseCurrencyChange`.
2. **Alarm to done**: 27 accounts with a cross-account transfer and one value without a rate; first run leaves
   `accountsDone` 25 and an alarm set; next run `done`, `skipped` counted once, no alarm; values equal from scratch.
3. **Resume after a reset**: after one run, build a fresh `LedgerDO` over the same `state` in `runInDurableObject`,
   finish with alarms; values equal from scratch.
4. **Interleaved writes**: between runs, create a transaction, a transfer, edit an amount, set a credit limit, create
   an account (not in `accountIds`, skipped) and remove an empty one (counts as done); values equal from scratch.
5. **Newer change wins, stale step**: start PLN, one run, start EUR: new `startedAt`, `accountsDone` 0; a step with the
   PLN identity writes nothing; finishes in EUR, equal from scratch.
6. **Retries then failed, then retry**: a trigger fails `UPDATE accounts`; each run sets `attempts` and an alarm at
   `now + STEP_BACKOFF_MS[i]` (read with `getAlarm()`); after the 5th retry `failed`, `error: 'revalue_failed'`,
   progress kept, no alarm; drop the trigger, `PUT` the same currency: 202, new `startedAt`; ends `done`.
7. **Delete and drop**: `deleteAccount` leaves no alarm and no record; a record whose currency differs from D1 (set D1
   directly) is dropped by the next step: status `null`, no alarm.
8. **Repeated step**: run the step for the same account twice (reset `accountsDone` in the record between them); every
   value is identical after the second run.
9. **D1 calls per run stay bounded**: count D1 calls of one alarm run over 25 accounts with a year of daily transactions
   in two foreign currencies; the count does not grow with the number of transactions or days. Measured: about 13 D1 calls per account, 318 per
   run of 25; the test bounds it at `ACCOUNTS_PER_RUN * 15`.

Tests 3, 4, 5, 6, 7 (drop part), 8 and 9 are the seven API tests accepted in the grill (Q13, round 2); 1, 2 and 7
(delete part) are added from the acceptance criteria.

Resume-first unit test (in `apps/api/test/ledger-do.test.ts`): with a running record stored, construct a fresh
`LedgerDO` over the same `state` and call `createTransaction` at once; when it resolves the record's `accountsDone` is
already 1.

Migrate: `ledger-do.test.ts` tests that call `ledger.revalue()` (lines ~165, 238, 248, 350, 363, 375, 398, 515) start
a change with `changeBaseCurrency` alongside the write and then drive alarms; the `changeBaseCurrency` describe
(~708-800) asserts statuses instead of counts (failure now via test 6). `api.test.ts`: `GET /settings` bodies gain
`baseCurrencyChange`; the "revalue counts" test becomes 200 `done` for no accounts.

Web unit test `apps/web/test/base-currency-change.test.tsx` (fake timers, mocked `apiGet`): polls only while running,
stops while hidden, one `invalidate` on done; `changeErrorMessage` never returns the code.

E2E `apps/web/e2e/base-currency.spec.ts`: rename to "changing the base currency revalues in the background..."; after
confirming, expect the card's status "Saved." (timeout 15 s), the EUR account's ref balance `100`, the budget line kept
with `0`, no app-wide alert on Settings; saving again answers 200 and shows "Saved.". `e2e/api.ts` `setBaseCurrency`
polls `GET /api/settings` until `baseCurrencyChange?.state !== 'running'`, so shared users with accounts do not race.

## Staging run (record in the PR)

After the merge deploys staging: sign up a test user, restore a synthetic backup (`POST /api/import/backup`) with 60
accounts in 3 currencies and about 50,000 transactions including transfers, then change the base currency from Settings.
Record: the PUT status and time, start-to-`done` wall time, the number of alarm runs, any `account_failed` lines in
Workers Logs (`msg: 'base_currency_change'`), one transaction created mid-change priced in the new currency, and the
final totals against a fresh export. Further limits go to the `ready-for-human` follow-up issue.
