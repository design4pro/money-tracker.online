# Plan: remaining P0 parity batch

Status: implemented. S1 #151, S2 #148, S3 #154, S4 #152, S5 #150, S6 #155, S7 #149, planned-flip refusal #153, S8 this PR.

Slug `p0-parity-batch`. Task branch `feat/p0-parity-batch`; each slice is one PR into it, cut from its tip.
Decisions: `docs/plans/p0-parity-batch.grill.md` (decisions 1 to 18), ADR-0001, ADR-0002, ADR-0003,
`docs/research/do-long-call-from-request.md`. Terms: `GLOSSARY.md` (Planned transaction, Confirm, Excluded from
statistics, List summary, Own funds, Revalue, Base currency change). Out of scope: original currency on transactions;
202 + status + resumable revalue (issue #147).

## Goal

A user can mark a transaction planned or excluded from statistics in the form and see both on the row; set or clear a
note and exclude or include rows in bulk; read the count, income, expense, net and transfers of the list or of the
ticked rows; choose to subtract credit limits from balances; and change the base currency as one step that finishes
(or says it failed) before the form returns, with budget amounts cleared only after they agree.

Rules for every slice: money is TEXT decimals summed with big.js (never floats, never SQL `SUM`); ledger writes go
through `LedgerDO`; schema changes ship a D1 migration from `pnpm -F @mt/db generate`; UI from shadcn/ui only
(`apps/web/src/components/ui`), following `PRODUCT.md` and `DESIGN.md`; user-facing strings in English; markers never by
colour alone. Before each PR: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus e2e (`dev-port`
skill) for UI or API changes.

## Test seams

- API: `apps/api/test/api.test.ts` through `fetchWorker` (Hono app + D1 + `LedgerDO` in the Workers pool).
- Ledger task: `apps/api/test/ledger-do.test.ts` (RPC on `LedgerDO`) and direct calls of `revalueUser(db, d1, userId)`
  with a counting D1 wrapper.
- Pure logic: `summarizeList` in `@mt/shared`; `ownFunds` in `apps/web/src/lib/own-funds.ts`; unit tests in
  `packages/shared/test` and `apps/web/test`.
- UI flows: Playwright in `apps/web/e2e`.

## Slices and dependencies

| Slice                                       | Depends on | Shares files with                                                                                 |
| ------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------- |
| S1 Form toggles and row markers             | -          | S3 (`routes/transactions.ts`, `transactions-table.tsx`), S4 (`@mt/shared` index, other interface) |
| S2 Bulk note and exclude/include            | -          | -                                                                                                 |
| S3 List summary                             | S1         | S1                                                                                                |
| S4 Subtract credit limits setting           | -          | S6 (`routes/currencies.ts`), S1 (`@mt/shared` index)                                              |
| S5 Revalue query budget                     | -          | -                                                                                                 |
| S6 Base currency change as one task         | S4, S5     | S4, S7 (`ledger-do.ts`)                                                                           |
| S7 Account delete and metadata via LedgerDO | -          | S6 (`ledger-do.ts`, appended methods)                                                             |
| S8 PARITY and docs                          | all        | -                                                                                                 |

Parallel without touching the same files: S2, S5, S7, and S1 or S4 (they add different interfaces to
`packages/shared/src/index.ts`, a trivial rebase). Then S3 (after S1) and S6 (after S4 and S5; rebase on
S7, whose `ledger-do.ts` change is two appended methods). S8 last.

## S1 Form toggles and row markers (decisions 1, 2, 3)

Files: `packages/shared/src/index.ts` (`TransactionDto.excludeFromStats: boolean`),
`packages/ledger/src/transactions.ts` (`excludeFromStats?` on `CreateTransactionInput` and `UpdateTransactionInput`,
written, no balance move), `apps/api/src/routes/transactions.ts` (`excludeFromStats` in `createBody`, so also in
`updateBody`), `apps/api/src/ledger-do.ts` (pass-through only if typing needs it),
`apps/web/src/components/transaction-form.tsx`, `apps/web/src/components/transactions-table.tsx`.

Acceptance:

- Create, income or expense: a "Planned" switch (off) and an "Exclude from statistics" checkbox (unchecked). Neither
  shows for a transfer.
- Edit: "Planned" shows only on a planned transaction. Turning it off confirms it: the form sends `isPlanned: false`
  and, when the date is in the future, `time` = now; a past date is kept. A real transaction never shows the switch.
- "Exclude from statistics" shows on edit for income and expense and round-trips through `PATCH`.
- `POST`/`PATCH /transactions` accept `excludeFromStats`; the flag does not change `currentBalance` or balance history.
- Rows show a "Planned" badge and an "Excluded from statistics" marker: an icon with visible text or an `sr-only` label.

Tests: API — create with `excludeFromStats: true` is returned by the list and leaves the balance unchanged; patch
flips it both ways; confirm of a planned row with a future date moves the balance. Web unit (`apps/web/test/forms.test.tsx`)
— toggles hidden for transfers, switch hidden on a real transaction, confirm sends `time` = now for a future date.
e2e (`ledger.spec.ts` or new `planned.spec.ts`) — create planned, see the badge, confirm it, badge gone, balance moved;
create excluded, see the marker.

## S2 Bulk note and exclude/include (decisions 4, 5)

Files: `apps/web/src/components/bulk-actions.tsx` only (API exists: `POST /transactions/bulk-update`).

Acceptance:

- Bulk bar gains "Set note" (an input; sends the text as `note`), "Clear note" (sends `note: null`), "Exclude from
  statistics" and "Include in statistics" (`excludeFromStats: true | false`).
- When `skipped` is not empty, a status message says how many transfer legs were skipped and why ("Transfers are
  changed from the transfer itself."). Polite live region, like the existing messages.

Tests: web unit for the request bodies; e2e (`bulk.spec.ts`) — tick two transactions and one transfer leg, set a note,
clear it, exclude and include; the leg is reported skipped and unchanged.

## S3 List summary (decisions 6, 7, 8)

Files: new `packages/shared/src/list-summary.ts` (exported from `index.ts`; add `big.js` to
`packages/shared/package.json`), `apps/api/src/lib/stats.ts` (import `allocateRefAmount` from `@mt/shared`, moved there
unchanged), `apps/api/src/routes/transactions.ts` (extract the list's WHERE builder from the `GET /transactions`
handler into one function used by both routes; add `GET /transactions/summary`), `apps/web/src/server/api.ts`, new
`apps/web/src/components/list-summary.tsx`, `apps/web/src/routes/_app/transactions.tsx`.

Design: `summarizeList(rows, { categoryIds? })` takes rows `{ type, refAmount, amount, transferId, splits }` and returns
`{ count, income, expense, net, transfers }` as decimal strings. A transfer counts once (dedupe by `transferId`) in
`transfers` and in `count`, never in income, expense or net. With `categoryIds`, a split row counts only the
`allocateRefAmount` shares of matching splits. The API feeds it every row matching the list filters (no `cursor`, no
`limit`); the browser feeds it the ticked rows of the loaded page.

Acceptance:

- `GET /transactions/summary` takes the list's query minus `cursor` and `limit`, answers the shape above in the base
  currency, includes planned rows when the list shows them, excluded rows and rows of excluded accounts. The trash view
  shows no totals.
- One line above the table, always visible: "N transactions · Income X · Expense Y · Net Z", plus "Transfers T" only when
  not zero; wraps on a phone. With rows ticked it shows their totals, otherwise the filter totals. Amounts through the
  existing money formatting (respects hidden amounts).

Tests: `packages/shared/test/list-summary.test.ts` — income/expense/net, transfer counted once with one or both legs,
split share under a category filter, decimals exact (`0.1 + 0.2`). API — summary equals the sum of all pages of a
paged list; filters applied; transfer counted once. e2e — the line shows filter totals, ticking rows switches it.

## S4 Subtract credit limits setting (decisions 9, 10, 14)

Files: `packages/db/src/schema/user-settings.ts` (`includeCreditLimitInStats` integer boolean, not null, default
false) + generated migration `packages/db/migrations/0011_*.sql`, `packages/shared/src/index.ts`
(`SettingsDto.includeCreditLimitInStats`), `apps/api/src/routes/currencies.ts` (`GET /settings` returns it; new
`PATCH /settings` with `{ includeCreditLimitInStats?: boolean }` upserting that column only), `apps/api/src/routes/analytics.ts`
and `apps/api/src/lib/net-worth.ts` (subtract `refCreditLimit` of accounts with a limit above 0 from net worth now and
from every trend point, current limit on every day), new `apps/web/src/lib/own-funds.ts`, `apps/web/src/lib/account-groups.ts`,
`apps/web/src/lib/credit-utilization.ts`, `apps/web/src/components/sidebar-accounts.tsx`,
`apps/web/src/components/accounts-table.tsx`, `apps/web/src/routes/_app.tsx`, `apps/web/src/routes/_app/accounts.tsx`,
the dashboard loader and `components/dashboard/credit-utilization-widget.tsx`, new
`apps/web/src/components/credit-limit-setting-form.tsx`, `apps/web/src/routes/_app/settings/index.tsx`.

Acceptance:

- Default off; with it off nothing changes anywhere.
- On: for every account with `creditLimit > 0`, the sidebar rows, accounts page rows, group totals, hide-zero, sorting
  and totals use `currentBalance - creditLimit` and `refCurrentBalance - refCreditLimit` (big.js, in `ownFunds`).
  Credit utilization reads used = limit - balance. Net worth and its trend subtract `refCreditLimit`.
- Unchanged with it on: the adjust-balance panel and transaction rows (real balance).
- Settings card: switch labelled "Subtract credit limits from balances", description exactly as decision 14. Saving
  calls `PATCH /settings` and invalidates the router so the sidebar updates.

Tests: `apps/web/test/own-funds.test.ts`, `account-groups.test.ts`, `credit-utilization.test.ts` with the flag on and
off. API — `PATCH /settings` round-trip, does not touch `baseCurrencyCode`; analytics net worth now and trend with the
flag on. `packages/db` schema test sees the column. e2e — turn it on, a card account with limit 1000 and balance 1200
shows 200 in the sidebar.

## S5 Revalue query budget (decisions 11, 18a)

Files: `apps/api/src/lib/rates.ts` (new `rateTable(db, currencyCodes, baseCode)`: one query per currency pair loading
every stored quote that `findRate` could use for that pair — direct, inverse and both EUR legs — then answers
"newest on or before day" in memory with the same inversion and EUR cross rules as `findRate`),
`apps/api/src/lib/ref-amount.ts` (a converter variant backed by `rateTable`), `apps/api/src/lib/revalue.ts` (load the
user's transactions once, resolve transfer sources from that set, price with the table),
`packages/ledger/src/revalue.ts` (`applyRevalue` writes the account's ref amounts in a fixed number of statements, for
example one `UPDATE ... FROM json_each(?)`, instead of one batch per 90 rows), new `apps/api/test/revalue-budget.test.ts`.

Acceptance:

- Same results as today: every ref amount, opening balance, credit limit, balance and balance history equal to the
  per-day `findRate` path; `skipped` counted the same way.
- The D1 call count of `revalueUser` does not depend on the number of transactions or days.

Tests (required): seed 4 accounts (base, two in foreign currencies, one transfer pair across currencies), two foreign
currencies with daily rates, and about 365 days of daily transactions; wrap the D1 binding so every `all`, `first`,
`run`, `raw`, `exec` and `batch` counts one; call `revalueUser(getDb(counted), counted, userId)`. Assert (1) the count
for 365 days equals the count for 30 days with the same accounts and currencies, and (2) it stays under a bound linear
in accounts and currency pairs (for example `10 × accounts + 2 × pairs + 5`). A `rateTable` unit test checks it agrees
with `findRate` on direct, inverse, EUR-derived and missing pairs, and on days before the first quote.

## S6 Base currency change as one task (decisions 11, 13, 15, 16, 17, 18b)

Files: `apps/api/wrangler.jsonc` (`"limits": { "cpu_ms": 300000 }` and `durable_object_io_tasks_prevent_eviction` in
`compatibility_flags`, top level and `env.staging`; `compatibility_date` unchanged), new
`apps/api/src/lib/base-currency.ts` (`changeBaseCurrency`), `apps/api/src/ledger-do.ts` (`changeBaseCurrency` method),
`apps/api/src/routes/currencies.ts` (`PUT /settings`), `apps/web/src/components/base-currency-form.tsx`.

Design: `LedgerDO.changeBaseCurrency({ baseCurrencyCode, clearBudgetAmounts })` puts one task on `#serial` and passes
the same promise to `this.ctx.waitUntil`. The task: if the code differs from the stored one and any budget assignment
exists and `clearBudgetAmounts` is not true, return `{ ok: false, error: 'base_currency_locked_by_budget', count }`;
otherwise delete every budget assignment of the user when asked, upsert `user_settings.base_currency_code`, then run
`revalueUser`. A revalue that throws after the setting was written returns `{ ok: false, error: 'revalue_failed' }`
(a result, because a cause does not survive RPC). Saving the same code re-runs the revalue and is never refused.

Acceptance:

- `PUT /settings` `{ baseCurrencyCode, clearBudgetAmounts? }`: 422 for an unknown currency; awaits the task; 200
  `{ baseCurrencyCode, accounts, skipped }`; 409 `{ error: 'base_currency_locked_by_budget', count }`; 500
  `{ error: 'revalue_failed' }` with the setting kept. No `waitUntil` in the route.
- Ledger writes sent during the change run after it and are priced in the new base currency.
- Form: Save stays pending until the answer. On 409, `ConfirmDialog` (`components/row-actions.tsx`) says "Changing the
  base currency clears all N budget amounts. Budget lines and their categories are kept."; confirming resends with
  `clearBudgetAmounts: true`. On `revalue_failed`: "Your base currency was saved, but some values were not converted.
  Save again to finish." When `skipped > 0`, a warning (wording below). The card description drops "in the background".

Tests: `ledger-do.test.ts` — a write queued during the change is priced in the new currency; a budget blocks a change
but not a same-code save; `clearBudgetAmounts` removes assignments and keeps lines and categories; a revalue that throws
(forced in the test) leaves the setting saved and returns `revalue_failed`; a second save re-runs it. API —
status codes and bodies above. e2e — with a budget amount, change currency, confirm the dialog, the budget shows no
amounts and the account shows the new base value.

PR checklist item (required): one run on staging with a large synthetic history (several accounts, two foreign
currencies, a few years of daily transactions); note the wall time of `PUT /settings` and the `LedgerDO` CPU time from
Workers observability in the PR body.

## S7 Account delete and metadata via LedgerDO (decision 12)

Files: `apps/api/src/ledger-do.ts` (append `updateAccountFields(accountId, fields)` and `removeAccount(accountId)`;
`deleteAccount` already names the user deletion. `removeAccount` returns `{ ok: true }`,
`{ ok: false, error: 'not_found' }` or `{ ok: false, error: 'account_has_transactions', count }`),
`apps/api/src/routes/accounts.ts` (`PATCH` without a credit limit and `DELETE` call them).

Acceptance: responses unchanged (200 with the account, 404, 409 with the count, 204). No route writes `accounts`
outside `LedgerDO`.

Tests: existing account API tests stay green; `ledger-do.test.ts` — a delete queued behind a revalue runs after it.

## S8 PARITY and docs

Files: `docs/cloudflare-port/PARITY.md` (rows: base currency lock, accounts credit-limit setting, bulk operations,
transaction summary and planned, exclusion; "Remaining P0" line), `packages/ledger/README.md` if it mentions revalue
batching. One commit after the slices merge, so no slice edits adjacent PARITY rows.

## Open points (not blocking)

- Copy for the skipped warning is not decided; proposed: "N values had no exchange rate for their day and keep their
  previous base-currency value."
- Decided (see the grill file, "Re-planning"): `PATCH /transactions/:id` with `isPlanned: true` on a real transaction
  returns 422 `planned_flip_not_allowed`; confirming a planned one stays allowed.
