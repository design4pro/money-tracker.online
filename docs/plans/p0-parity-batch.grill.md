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

None yet.

## Rejected options

None yet.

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
