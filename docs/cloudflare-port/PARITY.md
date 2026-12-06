# Feature parity matrix: moneymatter -> money-tracker.online

As of 2026-12-06 (origin/develop with the P0 parity batch from `feat/p0-parity-batch`). Source of truth for upstream: `legacy/moneymatter` (README, `packages/backend/src/{routes,models,services,crons}`, `packages/frontend/src/pages`).
Copy in the repo: `docs/cloudflare-port/PARITY.md`. Goal: port most features, without bank integrations, Stripe and Loki.

## Legend

- **Done**: works in the API and in the web app, with tests.
- **In progress**: partly done, with a description of what is missing.
- **Missing**: not started.
- **Cut**: a deliberate decision, not ported.
- Priority: **P0** finishes areas already started, **P1** large core areas, **P2** important but independent, **P3** later.
- Effort: S (up to about 1 PR), M (2-3 PRs), L (several PRs, a separate project).
- Mapping to Cloudflare: see the "Mapping to Cloudflare" section below.

## Mapping to Cloudflare

Upstream is a behavior specification, not code: we describe the rules and edge cases (upstream tests as acceptance criteria) and write only new code for Workers, D1 and DO. We do not copy Vue, Express, Sequelize, BullMQ or Redis code. Ported logic (formulas, rules) keeps the AGPL notices in `NOTICE.md`.

| Upstream             | Ours                                         |
| -------------------- | -------------------------------------------- |
| Postgres + Sequelize | D1 + Drizzle                                 |
| Ledger writes        | `LedgerDO` per user                          |
| BullMQ, crons        | Cron Triggers, Queues for large jobs         |
| Redis                | KV or DO state                               |
| S3, files            | R2                                           |
| SSE                  | DO with WebSocket Hibernation                |
| Email                | Cloudflare Email or Resend                   |
| AI                   | Workers AI + AI Gateway                      |
| MCP                  | Agents SDK `McpAgent` + OAuth on Better Auth |
| Stripe               | Polar webhooks in a Worker                   |
| Loki                 | Workers Logs + Sentry                        |

Amounts: TEXT decimal + big.js.

## Summary

| Area                                              | Status      | Priority |
| ------------------------------------------------- | ----------- | -------- |
| Sign-in and account                               | In progress | P1       |
| Currencies and exchange rates                     | In progress | P0       |
| Accounts                                          | In progress | P0       |
| Transactions (core)                               | In progress | P0       |
| Transfers                                         | In progress | P1       |
| Categories                                        | In progress | P2       |
| Tags, payees, splits                              | In progress | P2       |
| Attachments                                       | Missing     | P2       |
| User preferences                                  | In progress | P1       |
| Dashboard widgets                                 | In progress | P1       |
| Templates, automations, transaction groups        | Missing     | P2       |
| Refunds                                           | Missing     | P2       |
| Budgets                                           | In progress | P2       |
| Goals                                             | In progress | P2       |
| Recurring payments (subscriptions, bills)         | In progress | P1       |
| Trackers                                          | Missing     | P2       |
| Analytics and dashboard                           | In progress | P1       |
| Vehicles, loans (investments and venture are cut) | Missing     | P2       |
| Import and export, backup                         | In progress | P2       |
| AI and MCP                                        | Missing     | P2       |
| Sharing                                           | Missing     | P3       |
| Notifications                                     | Missing     | P2       |
| Billing (Polar)                                   | Missing     | P2       |
| Observability (PostHog, Sentry, CF Observability) | Missing     | P2       |
| i18n                                              | Missing     | P3       |
| Marketing site (Astro + emDash, separate track)   | Missing     | P2       |
| Mobile apps (Expo)                                | Missing     | P3       |
| Bank integrations, Stripe, Loki, Docker, Redis    | Cut         | -        |

## 1. Sign-in and account

Upstream: Better Auth, email, Google, GitHub, passkeys, email verification, password reset, OAuth for MCP, account deletion, demo mode.

| Feature                                                                    | Status      | Priority / effort | Dependencies and notes                                                                                                                        |
| -------------------------------------------------------------------------- | ----------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-up and sign-in with email                                             | Done        | -                 | Better Auth on D1, scrypt (Workers Paid plan)                                                                                                 |
| Sign-out, route protection                                                 | Done        | -                 |                                                                                                                                               |
| Email verification, password reset                                         | Done        | -                 | `packages/auth/src/auth.ts`, `routes/forgot-password.tsx`, `routes/reset-password.tsx`; works once mail is configured                         |
| Google and GitHub OAuth                                                    | In progress | P1 / S            | Code in `packages/auth/src/auth.ts`; needs OAuth app keys from the owner                                                                      |
| Passkeys                                                                   | Missing     | P2 / S            | Better Auth plugin                                                                                                                            |
| Account deletion after export (`POST /account/delete`, email confirmation) | Done        | -                 | One D1 batch in LedgerDO; no password re-entry and no grace period                                                                            |
| Demo mode (sample data, expires after 4 h)                                 | Missing     | P3 / M            | Needs sample data seeding                                                                                                                     |
| User preferences (dashboard layout, watched categories, FIRE)              | In progress | P1 / S            | `user_settings.preferences` JSON, `GET/PATCH /settings/preferences` (ADR-0005); watched categories done, dashboard layout in 2.7, FIRE in 2.8 |

## 2. Currencies and exchange rates

| Feature                                                        | Status  | Priority / effort | Dependencies and notes                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------- | ------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Currency list (30 seeded)                                      | Done    | -                 | Upstream has the full list and custom currencies                                                                                                                                                                                                                                                                                                                      |
| User's base currency (UI)                                      | Done    | -                 |                                                                                                                                                                                                                                                                                                                                                                       |
| Daily rates (Frankfurter/ECB, Cron), cross rates through EUR   | Done    | -                 |                                                                                                                                                                                                                                                                                                                                                                       |
| Automatic `refAmount`                                          | Done    | -                 |                                                                                                                                                                                                                                                                                                                                                                       |
| User-selected currencies (`users-currencies`)                  | Done    | -                 | Limits the list when adding an account                                                                                                                                                                                                                                                                                                                                |
| User's own rates (`user-exchange-rates`)                       | Missing | P2 / S            | Overrides the provider's rate                                                                                                                                                                                                                                                                                                                                         |
| Crypto and other rate sources (CoinGecko, HTTP)                | Missing | P2 / M            | It depended on investments (cut); we will return to it only if rates are needed on their own                                                                                                                                                                                                                                                                          |
| Revalue after a base currency change (`balance-revalue-sweep`) | Done    | -                 | `PUT /settings` answers 202 and `LedgerDO` revalues one account per alarm step (ADR-0004), rate from the transaction's day, within a query budget; the settings card and an app-wide alert show the progress                                                                                                                                                          |
| Lock on changes during revaluing (`checkBaseCurrencyLock`)     | Done    | -                 | No lock flag and no 423: other ledger writes queue between steps while a change runs, and totals may be off until it ends (ADR-0004). A failing step is retried with backoff, then the status is `failed` and saving again restarts it. Rows without a rate are counted as skipped, budget amounts in another currency answer 409 unless `clearBudgetAmounts` is sent |

## 3. Accounts

| Feature                                                                   | Status  | Priority / effort | Dependencies and notes                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------- | ------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create, list, details, name/status                                        | Done    | -                 |                                                                                                                                                                                                                                                                                                                                                                                                 |
| Edit in the UI (name, category, archiving, exclusion from statistics)     | Done    | -                 | `PATCH /accounts/:id`, `components/account-panels.tsx`                                                                                                                                                                                                                                                                                                                                          |
| Delete an account (with transaction count)                                | Done    | -                 | `DELETE /accounts/:id` only for an account without transactions; otherwise 409 with the count, and the UI suggests archiving                                                                                                                                                                                                                                                                    |
| Balance adjustment                                                        | Done    | -                 | `POST /accounts/:id/adjust-balance`, `packages/ledger/src/adjust.ts`; a transaction without a category                                                                                                                                                                                                                                                                                          |
| Account groups                                                            | Missing | P2 / S            | Grouping by account type is in the sidebar; the user's own groups later                                                                                                                                                                                                                                                                                                                         |
| Account types, credit limits, sorting, summaries                          | Done    | -                 | Account type in the form, sorting by name, totals by type in the sidebar; credit limit (`creditLimit`, `refCreditLimit`) written through `LedgerDO` and revalued with the base currency; credit utilization widget on the dashboard; setting `includeCreditLimitInStats` ("Subtract credit limits from balances", `PATCH /settings`) and own funds (balance minus limit) in balances and totals |
| Balance history (`balances`)                                              | Done    | -                 | `GET /analytics/balance-history?from&to&accountId`: base-currency balance per day, the opening, closing and change; all accounts counted in statistics or one account (even an excluded one); read-only over the `balances` table                                                                                                                                                               |
| Daily revaluation of foreign-currency balance history                     | Missing | P2 / M            | Upstream revalues the history of foreign-currency accounts each day (`foreign-currency-balance-history.md`); ours keeps each day's rate in `balances`, as `ref_current_balance` does, so net worth today and the balance history agree                                                                                                                                                          |
| Bank accounts (Monobank, SimpleFIN, LunchFlow, Walutomat, Enable Banking) | Cut     | -                 | Owner's decision                                                                                                                                                                                                                                                                                                                                                                                |

## 4. Transactions

Saving a transaction (form, API) is one `LedgerDO` task and one D1 batch: the row, payee and tags together, with an ownership check on category, payee and tags, and pricing in the base currency (`refAmount`) in the queue, so a concurrent base currency change cannot leave a value in the old currency. Changing the payee, tags and splits and `bulk-update` go through the queue the same way; account creation and balance adjustment also price the opening balance, the limit and the adjustment in the queue.

| Feature                                                                     | Status  | Priority / effort | Dependencies and notes                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------- | ------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add, edit (amount, type, date, note, category), cursor list, account filter | Done    | -                 |                                                                                                                                                                                                                                                |
| Trash, restore                                                              | Done    | -                 |                                                                                                                                                                                                                                                |
| Permanent delete from trash and the purge cron (`transactions-trash-purge`) | Done    | -                 | `bulk-delete`, `lib/purge-trash.ts` in the daily Cron                                                                                                                                                                                          |
| Change the account of an existing transaction                               | Done    | -                 | `PATCH /transactions/:id` with a different `accountId`, account picker in the form                                                                                                                                                             |
| Bulk operations (category, note, exclusion from statistics, trash, delete)  | Done    | -                 | `bulk-update`, `bulk-trash`, `bulk-restore`, `bulk-delete`; the UI covers category, note, exclude/include, trash, restore and delete                                                                                                           |
| Full filtering and search (dates, amounts, category, type, text)            | Done    | -                 | `GET /transactions`, `components/transaction-filter-bar.tsx`                                                                                                                                                                                   |
| Transaction summary, planned transactions and their UI                      | Done    | -                 | `GET /transactions/summary` and the totals line (count, income, expense, net, transfers) for the list or the ticked rows; "Planned" switch in the form, row markers; the API refuses real -> planned flips with 422 `planned_flip_not_allowed` |
| Exclusion from statistics                                                   | Done    | -                 | "Exclude from statistics" in the form, row marker, bulk exclude/include                                                                                                                                                                        |
| Original currency on a transaction                                          | Missing | P2 / S            | Out of scope of the P0 batch                                                                                                                                                                                                                   |
| Tags                                                                        | Done    | -                 | Tags and filter ready; category tags in section 6; tags and payee are saved atomically with the row (one `LedgerDO`, one D1 batch)                                                                                                             |
| Tag reminders (`tag-reminders`)                                             | Missing | P2 / S            | Depends on notifications (section 16)                                                                                                                                                                                                          |
| Payees and aliases: page, picker in the form, filter                        | Done    | -                 |                                                                                                                                                                                                                                                |
| Ignored payee names                                                         | Missing | P2 / S            | CSV import already creates payees from the file; the ignored names list does not exist yet                                                                                                                                                     |
| Splits                                                                      | Done    | -                 | Parts add up to the amount, statistics and budget count by parts; CSV skips them                                                                                                                                                               |
| Attachments (R2), invoices                                                  | Missing | P2 / M            | R2, limits, scan for unused (cron)                                                                                                                                                                                                             |
| Invoice matching and receipt reading (AI)                                   | Missing | P3 / M            | Depends on AI                                                                                                                                                                                                                                  |
| Transaction templates                                                       | Missing | P2 / S            |                                                                                                                                                                                                                                                |
| Automations (rules for new transactions)                                    | Missing | P2 / M            |                                                                                                                                                                                                                                                |
| Transaction groups                                                          | Missing | P2 / S            |                                                                                                                                                                                                                                                |
| Refunds and recommendations                                                 | Missing | P2 / M            |                                                                                                                                                                                                                                                |
| Duplicate detection, reconciliation, dangling pending                       | Missing | P3 / M            | Part of it makes sense only with banks                                                                                                                                                                                                         |
| Link to a portfolio and venture                                             | Cut     | -                 | Investments and venture are not built (decision 2026-12-02)                                                                                                                                                                                    |

## 5. Transfers

| Feature                                                               | Status  | Priority / effort | Dependencies and notes                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | ------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create a transfer between accounts (two legs, two currencies, atomic) | Done    | -                 |                                                                                                                                                                                                                                                                                                                                                            |
| Transfer form in the UI, list with the opposite leg                   | Done    | -                 | `components/transfer-form.tsx`                                                                                                                                                                                                                                                                                                                             |
| Edit, trash and delete a whole transfer (both legs)                   | Done    | -                 | `PATCH /transfers/:transferId` changes both legs and up to 4 accounts atomically in `LedgerDO`; `DELETE /transfers/:transferId` only for a transfer in the trash; editing and permanent deletion in the UI. `refAmount`: one value from the source leg's amount at the day's rate, the same on both legs (upstream computes each leg separately, test 192) |
| Link and unlink two transactions as a transfer                        | Missing | P1 / M            | Upstream `PUT /transactions/link` and `PUT /transactions/unlink`; new code through `LedgerDO`                                                                                                                                                                                                                                                              |
| Transfer recommendations and dismissals                               | Missing | P2 / M            | Guessing pairs from existing transactions                                                                                                                                                                                                                                                                                                                  |

## 6. Categories

| Feature                                                   | Status  | Priority / effort | Dependencies and notes                                                                                                                                                       |
| --------------------------------------------------------- | ------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List, add (name, color), archive                          | Done    | -                 |                                                                                                                                                                              |
| Edit (name, color, icon) in the UI                        | Done    | -                 | `PATCH /categories/:id`, `components/category-form.tsx`                                                                                                                      |
| Delete with moving transactions (`replaceWithCategoryId`) | Done    | -                 | `DELETE /categories/:id?replaceWith=` (`none` leaves the transactions without a category), `routes/categories.ts`; new areas (templates, trackers) add their own re-pointing |
| Nesting (up to 3 levels, parent validation, no loops)     | Done    | -                 | `packages/shared/src/category-tree.ts` (`MAX_CATEGORY_DEPTH = 3`)                                                                                                            |
| Default ("uncategorized") category and system categories  | Missing | P3 / S            | No system categories; balance adjustments and imports leave transactions without a category (`categoryId` null), "Other" from the default set is an ordinary category        |
| Default category set for new users                        | Done    | -                 | `packages/db/src/default-categories.ts`, `key` field                                                                                                                         |
| Category tags                                             | Missing | P2 / S            |                                                                                                                                                                              |
| Transaction count in a category                           | Done    | -                 | `GET /categories/:id/transaction-count`, delete screen                                                                                                                       |

## 7. Budgets

Upstream: budget plans (`budget-plans`), lines, line groups, periods, assignments, notes, line goals, plan accounts, plan cleanup (cron).

The first slice (a monthly budget with limits per category) is done: one plan per user in the base currency, lines with categories, the amount assigned for a month, spent (expenses minus refunds from the line's categories, counted by `refAmount`) and remaining. A category belongs to one line; a subcategory goes to the nearest line up the tree.

| Feature                                                           | Status  | Priority / effort | Dependencies and notes                                             |
| ----------------------------------------------------------------- | ------- | ----------------- | ------------------------------------------------------------------ |
| Budget lines with categories, monthly amount, spent and remainder | Done    | -                 | `GET /budget?month=`, `PUT /budget/lines/:id/assignments/:month`   |
| Budget view (monthly table, month navigation)                     | Done    | -                 |                                                                    |
| Multiple plans, cadences other than a month (days, half a month)  | Missing | P2 / M            | Today only the calendar month (UTC)                                |
| Line groups, line and period notes                                | Missing | P2 / S            |                                                                    |
| Carrying the remainder (carry: floor, signed, none)               | Done    | -                 | Mode on the line; chain from the line's first assignment. No reset |
| Pool to assign (Ready to Assign), zero-sum, ignored               | Missing | P2 / M            |                                                                    |
| Line goals (budget_another, refill_up_to, reach_balance)          | Missing | P2 / L            | Together with goals (section 8)                                    |
| Plan accounts (a subset of accounts), plan trash and cleanup cron | Missing | P2 / M            | Today all accounts are counted                                     |
| Copy assignments from the previous month                          | Done    | -                 | `POST /budget/copy`; does not overwrite existing assignments       |

## 8. Goals

The first slice is done: a goal in one currency with a target amount and an optional date, backed by accounts in the same currency. An account backs a goal with a percentage share or a fixed amount; fixed amounts are taken from the balance first (in the order the goals were created), shares split the rest, and the sum of shares on an account does not exceed 100% (archived goals do not hold a share). Progress, the missing amount and the monthly amount needed to reach the date are computed live.

| Feature                                                               | Status  | Priority / effort | Dependencies and notes                                                                                                        |
| --------------------------------------------------------------------- | ------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Goals, goal accounts (share or fixed amount), progress, page          | Done    | -                 | `GET/POST /goals`, `PUT /goals/:id/accounts`                                                                                  |
| Accounts in a currency other than the goal's (conversion at the rate) | Done    | -                 | Latest stored rate; no rate: the account counts as 0 with the `rateMissing` flag. A fixed amount is in the account's currency |
| Goal reached: `achievedAt`, holding period, `goals-reached-check`     | Missing | P2 / M            | Cron; today "reached" is computed live                                                                                        |
| Planned monthly contribution, status against the plan (ahead/behind)  | Missing | P2 / M            | Needs balance history                                                                                                         |
| Manual goal order, goal logo                                          | Missing | P3 / S            |                                                                                                                               |

## 9. Recurring payments

Upstream: `subscriptions`, periods, candidates (detection), tags, notifications, auto-record, planned.

The first slice is done: a rule "every N days/weeks/months/years" from a start date (the day of month is kept, clamped in short months), an optional end date, an account, a category and an amount in the account's currency. Each occurrence can be recorded manually (`record`) or skipped (`skip`); rules with auto-record are recorded by the daily Cron (up to 60 overdue occurrences per run). Recording is idempotent: a transaction carries `recurringId` and `occurrenceDate` with a unique index, so an interrupted run will not duplicate a transaction. A rule's schedule and account are immutable (a change means a new rule). `GET /recurring` also returns `refAmount`: the rule's amount in the base currency at the latest stored rate, `null` without a rate; the Recurring dashboard widget sums only those amounts and says how many payments it skipped.

| Feature                                               | Status  | Priority / effort | Dependencies and notes                                                                                |
| ----------------------------------------------------- | ------- | ----------------- | ----------------------------------------------------------------------------------------------------- |
| Recurring rules (period, end date, pause, page)       | Done    | -                 | `/recurring`, `POST /recurring/:id/record` and `/skip`                                                |
| Auto-record transactions (`subscription-auto-record`) | Done    | -                 | Cron `30 16 * * *`, catching up to 60 occurrences                                                     |
| Types: subscription, bill, installment                | Missing | P2 / M            | Today one rule with no type and no installment count                                                  |
| Periods with payment, linking existing transactions   | Missing | P1 / M            | Matching a transaction to an occurrence                                                               |
| Variable amounts, currency other than the account's   | Missing | P2 / S            |                                                                                                       |
| Candidate detection from history                      | Missing | P2 / M            |                                                                                                       |
| Reminders (mail, push)                                | Missing | P2 / M            | Depends on notifications and mail (Resend)                                                            |
| "Planned" view (list of upcoming occurrences)         | Done    | -                 | "Upcoming" table on /recurring: 30/90/365 days, computed in the browser from the rules; overdue first |
| Dashboard widget: payments for 30 days                | Done    | -                 | Sum of outflows, day bar, 5 nearest occurrences with "overdue" and "due soon" marks by the local date |

## 10. Trackers

Upstream: spending limits with lines and categories, sync rules, smart scan, suggestions.

| Feature                        | Status  | Priority / effort | Dependencies and notes |
| ------------------------------ | ------- | ----------------- | ---------------------- |
| Trackers with limits and usage | Missing | P2 / L            | Depends on categories  |

## 11. Analytics and dashboard

The first slice is done: `GET /analytics/overview?month=&months=` returns net worth (balances in the base currency of accounts not excluded from statistics), the month's income and expense totals, net expenses by category (expenses minus refunds) and a trend of the last months (default 6, max 24). The dashboard shows this as a grid of widgets (net worth, latest transactions, cash flow, spending breakdown); every chart has a table next to it with the same numbers. The shared `countedTransactions` query (without planned, trashed, transfers, and excluded transactions and accounts) is also used by budgets. Uncategorized income (salary) is not a refund and does not reduce expenses.

| Feature                                                                                                                                                                | Status      | Priority / effort | Dependencies and notes                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard: widget grid (net worth, cash flow, spending breakdown, latest transactions, recurring, budget, goals, credit utilization), month and 6/12 months of history | Done        | -                 | `components/dashboard/*`, data from `/analytics/overview`, `/budget`, `/goals` and `/recurring`; grid columns by content width (1-4), 6/12 months in `?months=12`, every chart with a table                                                                                                                                                                                                                                           |
| Dashboard: balance over time (chart)                                                                                                                                   | Done        | -                 | `GET /analytics/balance-history` (`apps/api/src/routes/balance-history.ts`), `components/dashboard/balance-trend-widget.tsx`: an area chart of the base-currency balance per day for all accounts or one, the dashboard month, with the days the balance changed as a table                                                                                                                                                           |
| Dashboard: latest transactions                                                                                                                                         | Done        | -                 | `components/dashboard/latest-transactions-widget.tsx`; avatars with initials, tags, a transfer as one row                                                                                                                                                                                                                                                                                                                             |
| Sidebar: 5 items (Planning: budget, goals, recurring), accounts grouped by type with totals in the base currency, Settings subpages                                    | Done        | -                 | `components/app-sidebar.tsx`, `components/sidebar-accounts.tsx`, `lib/account-groups.ts`; portfolios, venture and own groups are cut or later                                                                                                                                                                                                                                                                                         |
| Hiding amounts (eye button in the sidebar footer)                                                                                                                      | Done        | -                 | `components/hide-amounts.tsx`, `components/money.tsx`; state in the `mt_sidebar` cookie (`ha`), so the server renders hidden amounts right away (upstream: localStorage); amounts without sign and color, a screen reader hears "amount hidden"; fields in edit dialogs are not hidden, and the "Assigned" field in the budget is replaced by a hidden amount                                                                         |
| Sidebar: user menu (sign-out), collapse and expand all account groups, account type icons                                                                              | Done        | -                 | `components/user-menu.tsx`, `components/sidebar-accounts.tsx`, `lib/account-group-icons.ts`; account details and help later                                                                                                                                                                                                                                                                                                           |
| Sidebar: resizing by dragging the edge (256-420 px, default 320, saved in a cookie), icon rail (Ctrl/Cmd+B) with account groups in popovers with balances              | Done        | -                 | `components/sidebar-resize-handle.tsx`, `hooks/use-sidebar-resize.ts`, `lib/sidebar-width.ts`; beyond upstream: keyboard (separator per APG) and a width choice in the user menu (WCAG 2.5.7); unchanged on phones                                                                                                                                                                                                                    |
| Analytics page: 12-month cash flow and spending by category, every chart with a table                                                                                  | Done        | -                 | `routes/_app/analytics.tsx`, data from `GET /analytics/overview?months=12`                                                                                                                                                                                                                                                                                                                                                            |
| Dashboard: watched categories (watchlist)                                                                                                                              | Done        | P1 / M            | Top 5 root categories over 6 months with sparklines, this month and the change (`GET /analytics/spending-by-category/monthly`); the user picks the categories in a dialog (preference `watchedCategoryIds`)                                                                                                                                                                                                                           |
| Dashboard widgets: balance trend, cash flow, watchlist, credit utilization, recurring payments for 30 days, FIRE, custom layout                                        | In progress | P1 / M            | The grid and 10 widgets exist (`feat/dashboard-grid`, `feat/dashboard-cheap-widgets`, `feat/analytics-balance-history`, `feat/analytics-category-monthly`): net worth, latest transactions, cash flow, spending breakdown, recurring 30 days, budget, goals, credit utilization, balance trend (all accounts or one, the dashboard month), categories watchlist; missing: FIRE, custom layout; layout in user preferences (section 1) |
| Cash flow, money flow (Sankey), net worth over time                                                                                                                    | In progress | P1 / M            | Month-end net worth is in `GET /analytics/overview` (`netWorthTrend`) and on the dashboard; net worth today is the balance history at the end of today, the same figure as the Balance trend widget (a real transaction dated later counts from its day); no line chart and no Sankey; vehicles and loans are not in net worth yet                                                                                                    |
| Date range other than a month, period-over-period comparisons                                                                                                          | In progress | P2 / S            | Expenses structure compares each category and the total with the previous month (`GET /analytics/spending-by-category`); other ranges and Analytics itself are missing                                                                                                                                                                                                                                                                |
| Reports and pivot table                                                                                                                                                | Missing     | P2 / L            |                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Pre-aggregates for large histories (today a sum in the Worker from month rows)                                                                                         | Missing     | P2 / M            | With thousands of transactions in a month                                                                                                                                                                                                                                                                                                                                                                                             |

## 12. Investments, venture, vehicles, loans

Investments and venture are out of scope (decision 2026-12-02): we build neither them nor a price provider. Vehicles and loans stay on the list.

| Feature                                        | Status  | Priority / effort | Dependencies and notes                                                 |
| ---------------------------------------------- | ------- | ----------------- | ---------------------------------------------------------------------- |
| Portfolios, positions, investment transactions | Cut     | -                 | Decision 2026-12-02: we do not build investments, so no price provider |
| Daily prices (cron), watchlist alerts          | Cut     | -                 | Concerned investments                                                  |
| Venture (private transactions)                 | Cut     | -                 | Decision 2026-12-02: we do not build venture                           |
| Vehicles                                       | Missing | P3 / S            |                                                                        |
| Loans with a payoff projection                 | Missing | P2 / M            |                                                                        |

## 13. Sharing

| Feature                                                             | Status  | Priority / effort | Dependencies and notes                                                        |
| ------------------------------------------------------------------- | ------- | ----------------- | ----------------------------------------------------------------------------- |
| Sharing an account or tracker, household member access, invitations | Missing | P3 / L            | Affects the permission model in all queries; plan it sooner rather than later |

## 14. Import and export

The first slice is done. Export: `GET /export/transactions.csv` (transactions outside the trash and without transfers; columns date, account, type, amount, currency, category, payee, tags, note; text cells protected against spreadsheet formulas). Import: `POST /import/transactions` with columns date, account, type, amount and optionally currency, category, payee, tags and note; columns are found by header or given in `mapping` (field -> header), unknown ones are skipped; the response contains `headers` and `mapping`, so the UI shows a column picker for each field. Payee by name or alias, tags separated by a semicolon; the import creates missing payees and tags (the preview says how many). The file is checked as a whole (`dryRun` preview), one bad row rejects the whole file with a list of rows. Account and category by name (the category also as "Parent / Child"), an ambiguous name is an error. The base currency value comes from the rate on the transaction's day. An import is a batch (`import_batches`) that can be undone (moved to the trash). An import is one operation, `LedgerDO.importTransactions`: in the ledger queue the base currency value is computed again, and payees, tags, rows, the batch and balances go into one `db.batch()` (all or nothing, with an account version guard; `import_interrupted` removed, balance history rebuilt once per account). The route only reads the CSV, maps columns and checks rates (also in `dryRun`). At most 500 rows per file.

| Feature                                            | Status  | Priority / effort | Dependencies and notes                                                                                                                                                                                                                                                                         |
| -------------------------------------------------- | ------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transaction CSV export                             | Done    | -                 | Without transfers; date range in the API (`from`, `to`), the whole set in the UI                                                                                                                                                                                                               |
| CSV import (check, import, batches and undo)       | Done    | -                 | Column mapping in the UI, payees and tags from the file                                                                                                                                                                                                                                        |
| CSV import of large files                          | Missing | P2 / M            | Queues + R2; today a limit of 500 rows per file; ignored payee names from section 4                                                                                                                                                                                                            |
| Full JSON backup (`GET /export/backup.json`)       | Done    | -                 | All of the user's data                                                                                                                                                                                                                                                                         |
| XLSX export                                        | Missing | P2 / S            |                                                                                                                                                                                                                                                                                                |
| Restore from a JSON backup (`POST /import/backup`) | Done    | -                 | Only into an account without accounts and transactions; all or nothing in `LedgerDO.restoreBackup` (one `db.batch()` with an empty-account guard, balance history rebuilt once per account), ids from the file are kept, max 20,000 rows. Migration from moneymatter (another format): missing |
| Import OFX/QFX, YNAB, Wallet, MS Money             | Missing | P2 / M            |                                                                                                                                                                                                                                                                                                |
| Import from arbitrary text/statement (AI)          | Missing | P3 / M            | Depends on AI                                                                                                                                                                                                                                                                                  |

## 15. AI and MCP

| Feature                                                                                         | Status  | Priority / effort | Dependencies and notes                   |
| ----------------------------------------------------------------------------------------------- | ------- | ----------------- | ---------------------------------------- |
| Remote MCP server (OAuth, access levels)                                                        | Missing | P2 / L            | Workers, OAuth provider from Better Auth |
| Own model (OpenAI, Anthropic, Google, Ollama, OpenAI-compatible) for categorization and parsing | Missing | P3 / L            | User keys encrypted in D1                |

## 16. Notifications

| Feature                   | Status  | Priority / effort | Dependencies and notes                  |
| ------------------------- | ------- | ----------------- | --------------------------------------- |
| In-app notifications, SSE | Missing | P2 / M            | SSE through a Durable Object or polling |
| Email (reminders, alerts) | Missing | P2 / S            | Mail provider                           |
| Push (device tokens)      | Missing | P3 / M            | Together with the Expo app              |

## 17. Billing, observability, administration

| Feature                                                                   | Status  | Priority / effort | Dependencies and notes                  |
| ------------------------------------------------------------------------- | ------- | ----------------- | --------------------------------------- |
| Plans and entitlements (Polar instead of Stripe), webhooks, feature usage | Missing | P2 / L            | Plan and price decisions from the owner |
| PostHog, Sentry, Cloudflare Observability                                 | Missing | P2 / S            | Project keys                            |
| Admin panel, client logs, brand logos                                     | Missing | P3 / M            |                                         |
| i18n (EN, UK, ES, ID, RU)                                                 | Missing | P3 / M            | English only for now                    |

## 18. Deliberately cut

- Bank integrations: Monobank, SimpleFIN, LunchFlow, Walutomat, Enable Banking, together with pending reconciliation and account sync.
- Stripe (replaced by Polar), Loki (replaced by Cloudflare Observability), Docker/self-hosting and Redis/BullMQ (replaced by Workers, Cron, Queues).

## Order of work

The order of work, phases and rules (mapping to Cloudflare, UI only from shadcn/ui in the Kumo style) are described in `docs/plans/moneymatter-gap-roadmap.md`.

Remaining P0: none.

Critical dependencies: nested categories and splits before budgets and trackers; planned and Cron before recurring payments; export before account deletion; the permission model (sharing) affects every query, so write new queries with a single access check point.
