# Grill: remaining P0 parity batch

Slug: `p0-parity-batch`. Branch: `feat/p0-parity-batch`.
Source: `docs/cloudflare-port/PARITY.md`, "Remaining P0". Out of scope: original currency on transactions.

## Items

1. Transaction form: "planned" and "excluded from statistics" toggles.
2. Transactions list bulk actions in the UI: set note, exclude from or include in statistics.
3. Totals summary for the transactions list (upstream "transaction summary").
4. The `includeCreditLimitInStats` user setting.
5. The full base currency lock (upstream `checkBaseCurrencyLock`).

## Settled by the code and upstream (no question needed)

### Item 1

- `POST /transactions` takes `isPlanned`. `PATCH /transactions/:id` takes it too (`updateBody = createBody.partial()`), and
  `updateTransaction` in `packages/ledger/src/transactions.ts` moves the balance when the flag flips either way.
- `excludeFromStats` is **not** in the create or update body today, only in `bulk-update`. The form toggle needs it added
  to `createBody`, `CreateTransactionInput` and `UpdateTransactionInput` (ledger). It moves no balance.
- Transfers have no `isPlanned` (not in `transferBody`), and a transfer never counts in statistics, so neither toggle
  applies to a transfer. Upstream hides the planned toggle for transfers too (`resolveFormIsPlanned`).
- The list has no row marker for planned or excluded rows today; upstream shows both
  (`transactions-list/indicators/planned-indicator.vue`, `exclude-from-stats-indicator.vue`).

### Item 2

- `POST /transactions/bulk-update` accepts `note` (string, or null to clear) and `excludeFromStats`, runs in `LedgerDO`
  and skips transfer legs, reporting them in `skipped`. The glossary says a leg is never edited on its own, so the skip
  stays, although upstream lets a bulk note reach transfer legs.
- Upstream's bulk dialog sends a note only when it is non-empty after trimming, so upstream cannot clear notes in bulk.

### Item 3

- Upstream has `GET /transactions/summary` (`services/transactions/matching-transactions.ts`): the same filters as the
  list, every matching row (not only the loaded page), `{ count, income, expense, net, transfers }` in the base
  currency. A transfer whose two legs match counts once, in `transfers`, never in income, expense or net. Under a
  category filter a split transaction counts only its share in those categories. Planned and excluded rows count when
  the list shows them: the summary describes the list, not statistics.
- Upstream also shows the totals of the ticked rows (`sumSelectedTotals`, client side) while rows are selected, and the
  filter totals otherwise (`transactions-table.vue`, `selection-totals.vue`).
- Our list filters live in `listQuery` (`apps/api/src/routes/transactions.ts`). Both legs of a transfer carry the same
  `refAmount` (the source amount, see `lib/revalue.ts`). `allocateRefAmount` (used by `lib/stats.ts`) already splits a
  ref amount across splits.
- Sums must be big.js in the Worker (ADR-0002); SQL cannot add TEXT decimals.
- Upstream's "planned summary" (`/transactions/planned-summary`) feeds the projected balance, which is not in this batch.

### Item 4

- Upstream (`common/utils/account-balance.ts`, `services/stats/credit-limit-in-stats.e2e.ts`): with the setting on,
  every account with a credit limit above 0 shows `balance - creditLimit` and `refBalance - refCreditLimit`. It applies to
  account rows, sidebar group totals, zero-balance hiding, the accounts page totals and sorting, total balance, net
  worth history (the current limit subtracted on every day), and the credit utilization widget (a positive balance is
  read as available credit, so used = limit - balance). Default off. English label upstream: "Include credit limits in
  balance".
- Our surfaces that show balances: `sidebar-accounts.tsx`, `accounts-table.tsx`, `lib/account-groups.ts` (group totals,
  hide zero), `routes/analytics.ts` (net worth now and trend, from `refCurrentBalance` and balance history),
  `lib/credit-utilization.ts` (today debt-style only: used = the balance below zero).
- `user_settings` has only `base_currency_code`; a new column needs a D1 migration. `PUT /settings` takes only
  `baseCurrencyCode` and queues a revalue.
- Upstream exempts settings writes from the base currency lock (`PUT/PATCH /user/settings` in
  `base-currency-guard-coverage.e2e.ts`).

### Item 5

- Upstream: a Redis lock held by an async job; every authenticated mutating route returns 423
  `baseCurrencyChangeInProgress` while it is held, except a listed set (settings, notifications, billing, AI settings,
  data export, client logs). The UI polls `GET /user/currencies/change-base/status`.
- Upstream also refuses a base currency change (409) while the user has a budget plan, because budgeted amounts are plain
  numbers and would silently change currency (`validateBaseCurrencyChange`).
- Ours: `PUT /settings` writes `user_settings` outside `LedgerDO`, then calls `LEDGER.revalue()` in `waitUntil`. A failed
  revalue is only logged, and saving the same currency again does not re-run it. Every ledger write already queues
  behind the revalue in `LedgerDO` and is priced inside the queue.
- Writes that bypass `LedgerDO`: `DELETE /accounts/:id` and `PATCH /accounts/:id` without a credit limit write
  `accounts` directly. A delete during a revalue removes an account the revalue is about to update.
- Budget assignments (`budget_assignments.amount`) are in the base currency and are not converted by the revalue. Goals
  carry their own currency; recurring rules use the account currency.

## Decisions

Round 1 answers: Q3, Q4 and Q5 auto-accepted; the user answered "accept all" for the rest.

1. **Planned toggle (Q1).** The "Planned" toggle is offered on create for income and expense, never for transfers. On
   edit it shows only on a planned transaction; turning it off confirms the transaction: a future date becomes now, a
   past date is kept. A real transaction cannot be made planned again from the form.
2. **Exclude checkbox (Q2).** An "Exclude from statistics" checkbox, unchecked by default, on create and edit for
   income and expense, never for transfers. `excludeFromStats` is added to the create and update bodies and the ledger
   inputs; it moves no balance.
3. **Row markers (Q3, auto-accepted).** Rows show a "Planned" badge and an "Excluded from statistics" marker, each an icon
   with a text or screen-reader label, never colour alone.
4. **Bulk note (Q4, auto-accepted).** "Set note" replaces the note on the selected rows; "Clear note" sends `null`.
   Transfer legs are skipped and reported as skipped.
5. **Bulk exclude and include (Q5, auto-accepted).** Two bulk bar buttons, "Exclude from statistics" and "Include in
   statistics"; transfer legs are skipped and reported.
6. **Filter totals (Q6).** New `GET /transactions/summary`: the list's filters without `cursor` and `limit`, returning
   `{ count, income, expense, net, transfers }` as decimal strings in the base currency, summed with big.js in the Worker
   over every matching row. It sums what the list shows (planned rows when shown, excluded rows, rows on excluded
   accounts). A transfer counts once, in `transfers`, never in income, expense or net. Under a category filter a split
   transaction counts only its share in those categories (`allocateRefAmount`). The trash view has no totals.
7. **Selection totals (Q7).** While rows are ticked the totals cover the ticked rows only, computed in the browser with
   big.js from the loaded rows under the Q6 rules; with nothing ticked they show the filter totals.
8. **Placement (Q8).** One always-visible line above the table: "N transactions · Income · Expense · Net", with
   "Transfers" only when not zero; it wraps on a phone. No popover.
9. **Credit limit setting semantics (Q9).** When on, every account with a credit limit above 0 shows balance minus
   limit, and ref balance minus ref credit limit: account rows in the sidebar and on the accounts page, group totals and
   hide-zero, net worth now and its trend (the current limit subtracted on every day), and credit utilization (a
   positive balance is available credit, so used = limit - balance). The adjust-balance panel and transaction rows keep
   the real balance. Default off.
10. **Storing the setting (Q10).** D1 migration adding `user_settings.include_credit_limit_in_stats INTEGER NOT NULL
    DEFAULT 0`. `GET /settings` returns `includeCreditLimitInStats`; a new `PATCH /settings` takes
    `{ includeCreditLimitInStats?: boolean }` and upserts that column only. The base currency stays on `PUT /settings`.
    The field name matches upstream for backup parity.
11. **Base currency change (Q11, confirmed as R1 after the research).** One `LedgerDO` task writes the setting and then
    revalues; `PUT /settings` awaits it. Ledger writes queue behind it: no lock flag, no 423, no status endpoint.
    Saving the same currency again re-runs the revalue. The Save button stays pending until it finishes. ADR-0003,
    accepted with the research in `docs/research/do-long-call-from-request.md`. Mitigations in this batch:
    `limits.cpu_ms: 300000` in `apps/api/wrangler.jsonc`, and the revalue's D1 work batched so its query count grows
    with accounts, not with transactions or currency-days (rates loaded once per currency pair, updates in
    `db.batch()`), keeping a large history well under 1000 queries per invocation. Follow-up, not in this batch: 202 +
    a stored status + a resumable revalue (alarm or Workflow).
12. **Writes bypassing `LedgerDO` (Q12).** `DELETE /accounts/:id` and `PATCH /accounts/:id` (metadata) go through
    `LedgerDO`. Non-ledger writes are not ordered against a base currency change: currency list, categories, tags,
    payees, goals, recurring rules, budgets, the new setting. Follows ADR-0001; no new ADR.
13. **Budgets (Q13, refined by round 2 Q4).** While any budget assignment exists (a zero assignment is deleted, so
    any row counts), a base currency change answers 409 `base_currency_locked_by_budget` with the number of budget
    amounts. The form asks: "Changing the base currency clears all N budget amounts. Budget lines and their categories
    are kept." Confirming resends with `clearBudgetAmounts: true`, which deletes every budget assignment and then runs
    the change. Saving the same currency again is never refused. Two-way door, no ADR.
14. **Credit limit setting copy (round 2 Q1).** Glossary term "Own funds" (balance minus credit limit). Label
    "Subtract credit limits from balances"; description "Turn this on if you enter a credit card's balance as the
    credit you still have. Balances, net worth and credit utilization then subtract each account's credit limit, so
    they show only your own money. Income and expense are not affected." The API field stays
    `includeCreditLimitInStats`.
15. **Failed revalue (round 2 Q2).** The setting stays saved; `PUT /settings` answers 500 `revalue_failed`; the form
    says "Your base currency was saved, but some values were not converted. Save again to finish." Saving again
    re-runs the revalue.
16. **Missing rates (round 2 Q3).** Success answers `{ baseCurrencyCode, accounts, skipped }`; a missing rate does not
    block the change; the form shows a warning when `skipped` is above 0.
17. **Keeping `LedgerDO` alive (round 3 Q1).** The base currency change runs inside `LedgerDO`'s own
    `ctx.waitUntil`, and `apps/api/wrangler.jsonc` gains the `durable_object_io_tasks_prevent_eviction` compatibility
    flag, at the top level and in the staging environment. The compatibility date stays 2026-08-01. ADR-0003 updated.
18. **Proving the query budget (round 3 Q2).** Both: (a) a required unit test that seeds several accounts, two foreign
    currencies and about a year of daily transactions, counts the D1 calls during the revalue, and asserts the count
    grows with accounts and currency pairs, not with days (rates loaded once per currency pair); (b) a PR checklist
    item for the base currency slice: one staging run with a large synthetic history, its time and CPU noted in the
    PR. Follow-up for 202 + status + resumable revalue: issue #147.

## Rejected options

- Upstream's Redis-style lock with 423 on mutating routes and a polled status endpoint (Q11, ADR-0003).
- Fire-and-forget revalue in `waitUntil` (today's code) (Q11, ADR-0003).
- Totals in a popover behind a button (Q8).
- Converting budget amounts at the change day's rate, or leaving them unconverted (Q13).
- 202 + stored status + resumable revalue for this batch (R1; kept as the follow-up).
- Blocking a base currency change on a missing exchange rate (round 2 Q3).
- Upstream's label "Include credit limits in balance" (round 2 Q1).
- Letting a bulk note reach transfer legs, as upstream does (Q4; a leg is never edited on its own).
- Making a real transaction planned again from the form (Q1).

## Rounds asked

### Round 1

1. Planned toggle rules in the form.
2. Excluded-from-statistics checkbox in the form.
3. Row markers for planned and excluded rows.
4. Bulk note: set and clear.
5. Bulk exclude and include.
6. Filter totals: scope and endpoint.
7. Selection totals.
8. Where the totals sit.
9. What the credit limit setting changes.
10. Storing and writing the setting.
11. Base currency change as one `LedgerDO` task, no lock flag.
12. Account delete and metadata edits through `LedgerDO`.
13. Budgets when the base currency changes.

Needs outside facts (scout) for 11: whether a Durable Object RPC keeps running when the calling request is cancelled,
and the wall-time limits on a Worker request awaiting a long Durable Object call.

Deferred to round 2 (depends on 9): the setting's label, description and glossary term.

### Round 2

Facts found for round 2:

- `revalueUser` (`apps/api/src/lib/revalue.ts`) writes one `applyRevalue` per account, so a failure part way leaves
  some accounts revalued and others not; re-running fixes it.
- A value without an exchange rate (a transaction's day, an account's first day, today's rate for a credit limit) is
  counted in `skipped` and keeps its old base-currency value, i.e. stays in the previous base currency.
- `refConverter` reads the base currency from `user_settings`, so the task must write the setting before revaluing.
- Budget assignments of 0 are deleted (`PUT /budget/lines/:id/assignments/:month`), and there is no bulk clear: to
  pass the Q13 check a user must zero every month of every line by hand.
- Upstream English copy for the setting: label "Include credit limits in balance", description saying limits are
  subtracted from balances to show the actual financial position instead of available credit.

1. Credit limit setting: glossary term, label and description.
2. A failed revalue: response and form state.
3. Values without an exchange rate after a change.
4. How a user with budgets gets past the 409.

Answers: "accept all" for Q1 to Q4. R1 (Q11 revisited after the research): option (a), keep the awaited task, plus
`limits.cpu_ms` and batched D1 queries; 202 + status + resumable revalue becomes a follow-up issue.

### Round 3

Facts found for round 3:

- `findRate` (`apps/api/src/lib/rates.ts`) costs 2 to 6 D1 queries per currency and day, cached per day only, so the
  revalue's query count today grows with distinct currency-days; batching must load rates per currency pair.
- `durable_object_io_tasks_prevent_eviction` (default from compatibility date 2026-10-01; ours is 2026-08-01) makes
  `waitUntil` promises and pending RPC keep a Durable Object in memory for up to 15 minutes. D1 calls are not named.

1. Keeping `LedgerDO` alive after the caller leaves.
2. Proving the query budget.

Answers: "accept all" for Q1 and Q2.

### Re-planning

Answer: "yes" to refusing it. `PATCH /transactions/:id` with `isPlanned: true` on a real (non-planned) transaction
returns 422 `planned_flip_not_allowed`, checked in `updateTransaction` so every caller gets it; planned to real
(confirm) stays allowed and the form is unchanged. A two-way door: it can be relaxed later with upstream-style guards,
and it protects the links of future recurring-payment occurrences.
