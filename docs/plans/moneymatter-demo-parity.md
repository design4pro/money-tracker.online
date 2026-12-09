# MoneyMatter demo parity: specification and task list

Inputs: `docs/research/moneymatter-demo-audit.md` (the "audit"), `docs/research/moneymatter-upstream-map.md` (the "map").
Builds on `docs/plans/moneymatter-gap-roadmap.md` (on `origin/staging`, the "roadmap"). Every task here either points to a roadmap step or adds what the roadmap does not cover.

**Branch base.** This branch (`docs/moneymatter-demo-audit`) is cut from `main` and is 153 commits behind `origin/staging`. All statuses below are read from `origin/staging`. Cut every task branch from `origin/staging` and open its PR into `staging`.

## 1. Goal and non-goals

### Goal

Bring the money-tracker.online web app close to what a visitor sees in the MoneyMatter live demo: the same pages, the same ways to look at money (dashboard widgets, planning, analytics), and fewer of the demo's visible defects. We copy behaviour and layout, not the look. Our brand stays (orange, Sora and Inter, Kumo surfaces; see `PRODUCT.md` "Brand Commitments" and `DESIGN.md`).

### Non-goals

- The purple MoneyMatter look, its fonts and its compact amounts ("$61.1K").
- Investments, portfolios and venture deals. These were cut on 2026-12-02 (PARITY section 12); Q2 confirmed it on 2026-12-06 and kept FIRE on net worth (ADR-0006).
- Bank connections, Stripe, Loki and Docker (PARITY section 18).
- Languages other than English (PARITY i18n is P3).
- AI features, MCP connectors and household sharing in this plan. They stay on the roadmap's Phase 4.

### The demo is a server-side temporary account (decision for the user, Q1)

"View live demo" is not a static page. Upstream `POST /api/v1/demo` creates a real user (`demo-<uuid>@demo.local`), fills it from a pre-built template (36 months, USD with EUR and PLN), signs the visitor in, and deletes the account 4 hours later through a cron. It is rate limited per IP, and some controls are blocked in demo mode (map section 7). The banner counts down to the reset (audit, Overview).

| Option                                             | What it is                                                                                                                         | Cost and risk                                                                                                                             |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A. No demo                                         | Screenshots on the site only                                                                                                       | Nothing to run; visitors cannot try the app                                                                                               |
| B. One shared read-only demo                       | One seeded user; every write is refused; reseeded each night                                                                       | Cheap and safe, but visitors can only look, not add, and everyone shares one session                                                      |
| C. One temporary account per visitor (as upstream) | `POST /api/demo` creates a user flagged as demo, seeds it through `LedgerDO`, and deletes it after 4 h with a Durable Object alarm | Closest to the demo. Anonymous visitors write to production D1, so it needs a rate limit (and maybe Turnstile) and a cleanup we can trust |

**Recommendation: C, built late.** Build the sample-data fixture now (task A4), because e2e tests, screenshots and local dev need it anyway. Build the demo endpoint (I1 to I3) only after the dashboard and planning pages exist, so the demo has something to show. Use a DO alarm instead of a cron, because staging has no crons (`apps/api/wrangler.jsonc`, `env.staging.triggers.crons` is `[]`). This matches roadmap step 3.12.

## 2. Scope inventory

Status is our port on `origin/staging`: **present**, **partial**, **missing** or **out** (out of scope).

| Demo page or feature                                                                  | Status        | Our port today                                                                                             | Source                                 |
| ------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| One-click demo, banner, 4 h reset                                                     | missing       | PARITY section 1 "Demo mode" P3                                                                            | audit Overview; map section 7          |
| Sidebar: 5 items, accounts tree, hide amounts, collapse, resize                       | present       | PRs #76, #84, #85                                                                                          | audit Global navigation                |
| Sidebar sections for portfolios and ventures                                          | out           | Investments and venture are cut                                                                            | audit Global navigation                |
| Top bar: Add transaction                                                              | present       | Header "New transaction"                                                                                   | audit Global navigation                |
| Top bar: "Import data" in the Add menu                                                | missing       | Import lives in Settings                                                                                   | audit Global navigation                |
| Notifications (goal reached)                                                          | missing       | PARITY section 16                                                                                          | audit Global navigation                |
| Bank sync status, Send feedback                                                       | out           | No banks; no feedback service                                                                              | audit Global navigation                |
| Quick start panel (20 tasks)                                                          | missing       | Decision Q4                                                                                                | audit Global navigation; map section 6 |
| Dashboard widgets                                                                     | partial       | Net worth, cash flow, spending by category, recent transactions in fixed cards                             | audit Dashboard; roadmap widget table  |
| Dashboard: balance trend, watchlist, credit use, recurring, FIRE, tax rate, Customize | partial       | Done through roadmap 2.8 (FIRE); tax rate remains                                                          | audit Dashboard                        |
| Accounts list and edit                                                                | present       | Edit, delete and balance adjustment are on staging                                                         | audit Accounts                         |
| Accounts summary (total, assets, liabilities), credit limit                           | missing       | Roadmap Phase 4 P0                                                                                         | audit Accounts                         |
| Account detail page (`/account/:id`)                                                  | partial       | No detail route; editing happens in a panel                                                                | audit Accounts                         |
| Loans list, detail, payoff projection                                                 | missing       | PARITY section 12, P2/M                                                                                    | audit Loans                            |
| Vehicles                                                                              | missing       | PARITY section 12, P3/S; decision Q3                                                                       | audit Accounts                         |
| Investments, portfolio detail, venture                                                | out           | Decision 2026-12-02                                                                                        | audit Investments, Venture             |
| Transactions: filters, bulk, trash, splits, tags, payees, transfers                   | present       | PARITY section 4                                                                                           | audit Transactions                     |
| Transactions: Upcoming strip, totals chip, saved views, column settings               | missing       | Roadmap Phase 4 P0 (form toggles, totals)                                                                  | audit Transactions                     |
| Add transaction: templates, refund link, attachments, location                        | missing       | PARITY section 4, P2                                                                                       | audit Transactions                     |
| Transaction groups                                                                    | present       | PARITY section 4, P2/S                                                                                     | audit Groups                           |
| Automations                                                                           | missing       | PARITY section 4, P2/M                                                                                     | audit Automations                      |
| Optimizations hub                                                                     | out (for now) | Needs banks or AI; transfer matching stays a P2 row                                                        | audit Optimizations                    |
| Budget: lines, carry-over, copy month                                                 | present       | PARITY section 7                                                                                           | audit Budget                           |
| Budget: line groups, period overview panel, notes                                     | present       | PARITY section 7                                                                                           | audit Budget                           |
| Goals: list, backing accounts, progress                                               | present       | PARITY section 8                                                                                           | audit Goals                            |
| Goals: pace banner, reached state                                                     | missing       | PARITY section 8, P2                                                                                       | audit Goals                            |
| Trackers: auto-add or hand-picked, limit, used %, Add to tracker                      | present       | PARITY section 10                                                                                          | audit Trackers                         |
| Trackers: lines, income limits, tag rules, smart scan, widget, detail page            | missing       | PARITY section 10, P2 and P3                                                                               | audit Trackers                         |
| Recurring: rules, auto-record, upcoming                                               | present       | PARITY section 9                                                                                           | audit Recurring                        |
| Recurring: types and filters, monthly and yearly summary, mark paid                   | missing       | PARITY section 9, P1 and P2                                                                                | audit Recurring                        |
| Analytics, general (Trends, Cash flow, Net worth history, Pivot)                      | partial       | One page: 12-month cash flow and spending by category                                                      | audit Analytics; map section 2         |
| Analytics, investments (Drivers, Contributions, Projection)                           | out           | They need portfolios                                                                                       | audit Analytics                        |
| Analytics: FIRE                                                                       | missing       | F5, after C7 (Q2 resolved: keep FIRE on net worth, ADR-0006)                                               | audit Analytics                        |
| Settings, personal: Appearance, Language, General, Security                           | partial       | General exists; theme follows the system; English only; password reset done; sessions and passkeys missing | audit Settings                         |
| Settings, workspace: Categories, Tags, Payees, Import/Export                          | present       | `/settings/*`                                                                                              | audit Settings                         |
| Settings, workspace: Currencies, Account groups                                       | partial       | Base and user currencies are in General; no account groups                                                 | audit Settings                         |
| Settings: Backup and restore, delete account                                          | present       | PARITY sections 1 and 14                                                                                   | audit Settings                         |
| Settings: AI, Shared with me, Household                                               | out           | Roadmap Phase 4, P2 and P3                                                                                 | audit Settings                         |
| 404 page                                                                              | present       | `NotFound` inside the shell                                                                                | audit 404                              |

## 3. Design changes

Constraints from `PRODUCT.md` and `DESIGN.md`:

- Every amount goes through `Money`, with full figures and an ISO code, never compact.
- Every date goes through `formatDate` ("2 Dec 2026").
- One type scale; semantic tokens only; shadcn only.
- 44px touch targets; no sideways scroll at 375px.
- Each chart has a table with the same figures.

We take the demo's layout ideas, not its defects. "Designer pass" means the designer shapes the item before the implementer starts.

| #    | Item (audit evidence)                                                                                                                    | What we do                                                                                                                                                                                                                                                                     | Touches                                                                                        | Designer pass         |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------- |
| DS1  | Truncation is the most common defect: budget names "R…", "Transpo…"; dashboard "Main…"; tag pills "Wan"; nav item "Investment projecti…" | Add a truncation-priority rule to DESIGN.md "Tables and lists". Amounts never truncate. The name is the last text to truncate. Badges, pills and progress captions move to the row's second line before they squeeze the name. Nav labels must fit at the 256px sidebar width. | `DESIGN.md`; `budget-view.tsx`, `transactions-table.tsx`, `dashboard-view.tsx`; every new list | Yes                   |
| DS2  | Number formats mix "$21.61k", "$61.1K" and "21,610.11 USD"                                                                               | Keep our rule: full figures through `formatMoney`. The only open point is chart axis ticks: either compact ticks, with the full figures in the table beside the chart, or full figures. Record the choice in DESIGN.md "Chart".                                                | `DESIGN.md` Chart; `components/charts.tsx`                                                     | Yes (axis ticks only) |
| DS3  | Date formats mix ISO "2026-12-05", "Dec 5", "3 Dec 2026" and "Dec 3, 2026"                                                               | Already one rule (`formatDate`, `en-GB`). Add a unit test that fails on a date formatted outside `lib/format.ts` (`toLocaleDateString`, `toISOString` shown in JSX).                                                                                                           | `apps/web/test/`; `lib/format.ts`                                                              | No                    |
| DS4  | Balance trend repeats x labels ("Dec 1, Dec 1, Dec 2") and clips y labels; the Average label overlaps the bars                           | Make one tick per unique day or month. Size the Y axis width from the longest formatted tick. Put the reference-line label outside the plot area.                                                                                                                              | `components/charts.tsx`; new chart helpers in `lib/`                                           | Yes (label placement) |
| DS5  | Phone: the hamburger has no accessible name; the bottom bar has 4 of 5 destinations; a floating Quick start badge covers amounts         | Our bottom bar already has the five items (`bottom-nav.tsx`). Check that the phone sidebar toggle has a name. Rule: nothing floats over list content.                                                                                                                          | `bottom-nav.tsx`, `app-sidebar.tsx`; e2e                                                       | No (verify only)      |
| DS6  | The Quick start panel squeezes the dashboard and makes widgets truncate                                                                  | If we build onboarding (Q4), it must not take width from the content. Recommendation: a dismissible checklist card at the top of the dashboard, plus the existing empty states.                                                                                                | `dashboard-view.tsx`; new `onboarding-card.tsx`                                                | Yes                   |
| DS7  | Heading sizes and weights vary across pages                                                                                              | One Scale Rule audit. `routes/_app/analytics.tsx` already has two `h1` styles: `text-2xl font-semibold` on line 35, `text-2xl` on line 49. `dashboard-view.tsx` gives `CardTitle` a `text-lg` class; check it against the 1rem card title.                                     | `routes/_app/*.tsx`, `dashboard-view.tsx`                                                      | Light (confirm sizes) |
| DS8  | The faded "Create portfolio" button gives no reason; icon buttons lack names                                                             | Rule in DESIGN.md: a disabled control says why (visible text or a tooltip on a focusable wrapper). Every icon button has an accessible name. The demo's restricted controls (I2) follow this rule.                                                                             | `DESIGN.md` Buttons; `row-actions.tsx` pattern                                                 | Yes                   |
| DS9  | Phone: the Cash flow card is wider than the other cards                                                                                  | Use one card padding token on the dashboard grid; check at 375px.                                                                                                                                                                                                              | Dashboard grid (C1)                                                                            | Verify in C1          |
| DS10 | A section nav for Analytics, as in the demo                                                                                              | Use the existing section nav (`section-nav.tsx`), following the Nav growth rule (at least 2 real pages). Group labels only when a group has 2 or more pages.                                                                                                                   | `lib/navigation.ts`, `section-nav.tsx`                                                         | Yes (F1)              |

## 4. Data-consistency investigations (do first)

These are investigations, not confirmed bugs. Each ends with a short written finding in the PR description, plus a test. If it finds a real fault in our code, it opens a bug task.

- **I-NW (task A1). The net worth figure differs between pages.** The demo shows $151,449.68 on the dashboard and $150,881.14 on Net worth history (audit, Analytics). The cause upstream is unverified. One hypothesis: the dashboard uses `combined-balance-history` per day (`balance-trend.vue:356`), while the analytics page uses `net-worth-history` in weekly buckets (`stats.route.ts:14,17`), so the last bucket may not be today.
  - Our port has the same risk. `GET /analytics/overview` returns `netWorth` as a sum of current balances (`apps/api/src/routes/analytics.ts:94`). `netWorthTrend` comes from `netWorthAt` over the `balances` table at month ends (`lib/net-worth.ts`).
  - Check that the current month's trend point equals `netWorth` when no future-dated or planned transaction exists. List the cases where they may differ: planned transactions, transactions dated later in the month, excluded accounts, rate changes.
  - Decide one definition of "net worth today" for the dashboard, Balance trend (C3) and Net worth history (F3).
- **I-PV (task A2). Pivot shows extreme deltas (+10714%).** Upstream `computeDelta` divides the change by the previous month's size (`pivot-report/composables/pivot-derivations.ts:57`). A previous month of a few dollars therefore gives a huge percentage. This looks like a small-base effect, not a sum error (unverified against the demo data). Before F4, decide what we show: for example "new" when the previous month is zero, and no percentage when the previous month is below a set share of the row's average. Record the rule in DESIGN.md.
- **I-OT (task A3). Other odd figures to read from upstream before building the related feature:**
  - Loan payoff shows Apr 2030, but start plus term is Jun 2030. Possibly extra payments; unverified.
  - Goals shortfall shows $362 against 2,117 − 1,756 = 361. Probably rounding of medians; unverified.
  - FIRE "Saved $90.9K" matches neither portfolios nor net worth. Read upstream: it is cash plus card and overdraft balances plus portfolios, with ventures, vehicles and loans only when switched on. Our FIRE uses net worth instead (ADR-0006); the formula spec is in `docs/plans/fire-widget.md`.
  - The porter writes the formula and its inputs as a behaviour spec for G1, E2 and C7.

## 5. Tasks

Rules for every task:

- Money is TEXT decimals with big.js, never floats.
- Ledger writes go through `LedgerDO`.
- shadcn only, semantic tokens only, English strings only.
- Comments describe the current code.
- `legacy/` is read-only; ported formulas keep the AGPL note in `NOTICE.md`.
- Gate: `pnpm format:check && pnpm typecheck && pnpm test`, plus `pnpm -F @mt/web e2e` for UI or API changes.
- One PR per task unless the task says otherwise.
- "Roadmap x.y" means the roadmap already owns the task; this plan only adds demo-derived acceptance.
- Owners: implementer, porter (behaviour spec from upstream), designer, tester.
- "Opus" means the task touches the ledger, the DO, money arithmetic or a D1 migration.
- **Blocked** means it waits for a user decision in section 6.

### A. Investigate and prepare

| ID  | Title                                                                                                               | Type          | Owner               | Depends | Opus | Touches                                                                               | Done when                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------- | ------- | ---- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Net worth agrees across pages                                                                                       | investigation | porter, implementer | none    | yes  | `apps/api/src/routes/analytics.ts`, `lib/net-worth.ts`, `apps/api/test`               | A written finding exists; an API test asserts that the dashboard figure equals the current trend point, or documents each allowed difference                                                  |
| A2  | Pivot delta rule                                                                                                    | investigation | porter, designer    | none    | no   | `DESIGN.md` Chart or Tables                                                           | The rule for small or zero bases is in DESIGN.md, with 3 worked examples                                                                                                                      |
| A3  | Specs for loan payoff, goals pace and FIRE "Saved"                                                                  | investigation | porter              | none    | no   | `docs/cloudflare-port/` spec notes                                                    | Each formula has inputs, rounding and an upstream test cited as acceptance                                                                                                                    |
| A4  | Sample-data fixture (36 months, USD with EUR and PLN, accounts, categories, tags, payees, recurring, goals, budget) | feature       | implementer         | none    | yes  | new `packages/db/src/sample-data.ts` or `apps/api/src/lib/sample-data.ts`; e2e helper | **Done.** It is deterministic (fixed seed and clock); it writes only through `LedgerDO`; it seeds a fresh user locally in under 30 s; e2e can use it; it never runs against remote D1 from CI |
| A5  | DESIGN.md rules: truncation priority (DS1), axis ticks (DS2), disabled with a reason (DS8)                          | design        | designer            | A2      | no   | `DESIGN.md`                                                                           | The rules are written with examples; the ui-critic checklist references them                                                                                                                  |

### B. Fix what already exists

| ID  | Title                        | Type   | Owner       | Depends | Opus | Touches                                                                  | Done when                                                                                                                                                |
| --- | ---------------------------- | ------ | ----------- | ------- | ---- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | One heading scale (DS7)      | design | implementer | A5      | no   | `routes/_app/analytics.tsx`, `dashboard-view.tsx`, other `routes/_app/*` | Every `h1` uses the page-title style; card titles match DESIGN.md; a unit test or grep finds no ad-hoc heading sizes                                     |
| B2  | Format guard test (DS3)      | design | tester      | none    | no   | `apps/web/test/format-rules.test.ts`                                     | The test fails on dates or money formatted outside `lib/format.ts` and `Money`                                                                           |
| B3  | Chart ticks and labels (DS4) | design | implementer | A5      | no   | `components/charts.tsx`, `lib/chart-ticks.ts` (new)                      | Unit tests: no duplicate ticks, the Y axis width fits the longest tick, the reference label never overlaps bars; checked at 375 and 1280, light and dark |
| B4  | Accessibility sweep          | design | tester      | none    | no   | `apps/web/e2e/`                                                          | axe passes on every `_app` route at 375 and 1280, light and dark; every icon button has a name; controls are 44px on touch                               |

### C. Dashboard (roadmap Phases 1 and 2)

| ID  | Title                                                                      | Type    | Owner                 | Depends    | Opus | Touches                                                                       | Done when                                                                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------- | ------- | --------------------- | ---------- | ---- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Roadmap 1.2: dashboard grid and period switcher                            | feature | designer, implementer | B3         | no   | `dashboard-view.tsx`, `charts.tsx`, `month-nav.tsx`                           | Widgets sit in a 1, 2 or 3 column grid; nothing truncates in Latest transactions at 1280 with a 320px sidebar (DS1); card padding matches on phone (DS9)                                                                                                                                          |
| C2  | Roadmap 1.3: Recurring, Budget, Goals, Credit utilization widgets          | feature | implementer           | C1, D1     | no   | `components/widgets/*` (new)                                                  | Each widget has an empty state and a table of its figures; credit utilization uses `creditLimit` from D1                                                                                                                                                                                          |
| C3  | Roadmap 2.4: `GET /analytics/balance-history` and the Balance trend widget | feature | implementer           | A1, C1     | yes  | `apps/api/src/routes/analytics.ts`, `packages/shared`                         | The today figure equals the A1 definition; the delta vs the previous period is computed with big.js; tested with an empty period and with several currencies                                                                                                                                      |
| C4  | Roadmap 2.5: category monthly series, donut comparison, Watchlist          | feature | implementer           | C1         | yes  | `analytics.ts`, `lib/stats.ts` (`countedTransactions`)                        | Sums match the Analytics page for the same month; refunds and splits follow PARITY section 11                                                                                                                                                                                                     |
| C5  | Roadmap 2.6: user preferences (`GET/PUT /settings/preferences`)            | feature | implementer           | none       | yes  | new D1 migration, `packages/db/src/schema/user-settings.ts`, `@mt/shared` zod | The migration applies locally; an unknown key is rejected; a missing key returns its default                                                                                                                                                                                                      |
| C6  | Roadmap 2.7: Customize (on/off, order, no drag-and-drop)                   | feature | designer, implementer | C5, C1     | no   | `components/dashboard-customize.tsx` (new)                                    | The layout persists through C5; it is keyboard operable; the "Add category" button appears once (the demo showed it twice)                                                                                                                                                                        |
| C7  | Roadmap 2.8: FIRE progress widget                                          | port    | porter, implementer   | A3, C3, C5 | yes  | `lib/fire.ts` (new), widget                                                   | Q2 resolved (keep FIRE, Saved is net worth; ADR-0006, plan `fire-widget.md`). The "Saved" basis is defined and shown in the widget's table; the AGPL note is added. Done: `packages/shared/src/fire.ts`, `GET /analytics/fire`, `components/dashboard/fire-widget.tsx` and `fire-assumptions.tsx` |

### D. Accounts and transactions

| ID  | Title                                                                                           | Type    | Owner               | Depends | Opus | Touches                                                                                            | Done when                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------- | ------- | ------------------- | ------- | ---- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Accounts summary strip (total, assets, liabilities) and credit limit field (roadmap Phase 4 P0) | feature | implementer         | none    | yes  | `accounts.tsx`, `account-form.tsx`, `packages/shared` `AccountDto`                                 | Totals use big.js in the base currency, with "≈" when any amount is converted; credit limit can be edited and is shown                                |
| D2  | Transactions: Upcoming strip, planned toggle, totals chip "N · total" (roadmap Phase 4 P0)      | feature | implementer         | none    | yes  | `transactions.tsx`, `transaction-form.tsx`, `transactions-table.tsx`, API summary                  | The chip follows the active filters; planned rows are excluded from the totals; "Mark paid" records through `LedgerDO`                                |
| D3  | Saved views and column settings                                                                 | feature | implementer         | C5      | no   | `transaction-filter-bar.tsx`, `transactions-table.tsx`                                             | A view saves and restores filters; hidden columns persist; the empty state reads "No saved views yet"                                                 |
| D4  | Transaction groups (`/transaction-groups`)                                                      | port    | porter, implementer | none    | yes  | new migration, `apps/api/src/routes/groups.ts`, new route                                          | **Done.** Each group's net uses big.js in the base currency; deleting a group never deletes its transactions                                          |
| D5  | Templates in the New transaction dialog                                                         | port    | porter, implementer | none    | yes  | new migration, `new-transaction-dialog.tsx`                                                        | **Done.** A template fills the form; the amount is a TEXT decimal; changing a template never changes past transactions                                |
| D6  | Automations (rules, first match wins, order)                                                    | port    | porter, implementer | D4      | yes  | new migration, rule engine in `packages/ledger` or `apps/api/src/lib`, `/transactions/automations` | **Done.** Two PRs (engine plus API, then UI). Rules run inside the `LedgerDO` write path for new transactions; upstream tests are cited as acceptance |

### E. Planning

| ID  | Title                                                                                                         | Type | Owner                 | Depends | Opus | Touches                                                 | Done when                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------- | ---- | --------------------- | ------- | ---- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| E1  | Recurring: types (subscription, bill, installment), filters, monthly and yearly summary, mark paid per period | port | porter, implementer   | none    | yes  | migration, `routes/recurring.ts`, `recurring-panel.tsx` | The summary sums with big.js; "Mark paid" is idempotent (reuses `recurringId` and `occurrenceDate`) |
| E2  | Goals: pace banner ("need X/mo, save median Y/mo") and reached state                                          | port | porter, implementer   | A3, C3  | yes  | `routes/goals.ts`, `goals-panel.tsx`                    | The rounding is specified and tested (the $362 case); "reached" is stored, not only computed live   |
| E3  | Budget: line groups, notes, period overview (carried + assigned + activity = available, spending pace)        | port | designer, implementer | none    | yes  | migration, `routes/budget.ts`, `budget-view.tsx`        | **Done.** The breakdown adds up exactly; line names never truncate before badges (DS1)              |
| E4  | Trackers (auto-add or hand-picked, used %)                                                                    | port | porter, implementer   | none    | yes  | migration, new `routes/trackers.ts`, `/trackers` page   | **Done.** Two PRs. Over 100% shows its sign and figure, not only colour                             |

### F. Analytics

| ID  | Title                                                                                     | Type    | Owner                 | Depends    | Opus | Touches                                                          | Done when                                                                                          |
| --- | ----------------------------------------------------------------------------------------- | ------- | --------------------- | ---------- | ---- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| F1  | Analytics section nav plus the Cash flow page (year, income, expenses, net, savings rate) | design  | designer, implementer | B3         | no   | `lib/navigation.ts`, `section-nav.tsx`, `routes/_app/analytics*` | Follows the Nav growth rule (DS10); the old `/analytics` URL still works; each chart has a table   |
| F2  | Trends comparison (expenses or income, vs previous period, by category, over time)        | feature | implementer           | C4, F1     | yes  | `analytics.ts`, new route                                        | The previous-period figure and percentage use big.js; the Average label is placed per B3           |
| F3  | Net worth history                                                                         | feature | implementer           | A1, C3, F1 | yes  | `analytics.ts`, new route                                        | The last point equals the dashboard figure (A1); the liabilities series has its sign               |
| F4  | Pivot (rows category, payee or account × months)                                          | port    | porter, implementer   | A2, F1     | yes  | new endpoint, new route, `@container` table                      | Deltas follow the A2 rule; the table is usable at 375 (list layout or a scroll region with a name) |
| F5  | FIRE page                                                                                 | port    | porter, implementer   | C7         | yes  | new route                                                        | Q2 resolved: Saved is net worth (ADR-0006); reuses `buildFirePlan` from C7                         |

### G. Loans and vehicles

| ID  | Title                                                  | Type | Owner               | Depends | Opus | Touches                                                  | Done when                                                                                                     |
| --- | ------------------------------------------------------ | ---- | ------------------- | ------- | ---- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| G1  | Loans: list, detail, record payment, payoff projection | port | porter, implementer | A3      | yes  | migrations, `routes/loans.ts`, `/loans` pages, net worth | Two PRs (API, then UI). The projection matches the A3 spec; loans count as liabilities in net worth and in A1 |
| G2  | Vehicles as assets                                     | port | porter, implementer | G1      | yes  | migration, accounts                                      | **Blocked (Q3).**                                                                                             |

### H. Shell and settings

| ID  | Title                                                                                   | Type    | Owner                 | Depends | Opus | Touches                             | Done when                                                                                     |
| --- | --------------------------------------------------------------------------------------- | ------- | --------------------- | ------- | ---- | ----------------------------------- | --------------------------------------------------------------------------------------------- |
| H1  | Theme: Light, Dark or System in Settings                                                | feature | designer, implementer | none    | no   | `__root.tsx`, settings page, cookie | **Blocked (Q5).** The server renders the right theme on first paint; System stays the default |
| H2  | Onboarding checklist (DS6)                                                              | feature | designer, implementer | C1, C5  | no   | `onboarding-card.tsx`               | **Blocked (Q4).** Never squeezes or covers content; dismissal persists                        |
| H3  | In-app notifications (goal reached, recurring due), polling                             | feature | implementer           | E2      | yes  | migration, header popover           | **Blocked (Q6).** "Mark all as read" works; no SSE or WebSocket in this task                  |
| H4  | Settings nav groups (Personal, Workspace) and "Import data" in the New transaction menu | design  | designer, implementer | H1      | no   | `lib/navigation.ts`, header         | Groups appear only when each has 2 or more pages                                              |

### I. Demo mode (roadmap 3.12)

| ID  | Title                                                                                                              | Type    | Owner                 | Depends    | Opus | Touches                                 | Done when                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------ | ------- | --------------------- | ---------- | ---- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| I1  | `POST /api/demo`: demo user, seeded from A4 through `LedgerDO`, deleted after 4 h by a DO alarm, rate limit per IP | feature | implementer           | A4, C3, E1 | yes  | `apps/api`, `packages/auth`, D1         | **Done.** Deletion removes D1 rows and DO storage; a test proves nothing is left; can be switched off with an env var |
| I2  | Demo banner with countdown; blocked controls with a reason (DS8)                                                   | feature | designer, implementer | I1         | no   | `_app.tsx`, a `demo-restricted` wrapper | **Done.** At expiry the visitor is signed out and lands on sign-in with a notice                                      |
| I3  | Site: "View live demo" button and section                                                                          | feature | implementer           | I1         | no   | `apps/site`                             | **Done.**                                                                                                             |

**Count by type:** port 12, feature 18, design 7, investigation 3, bug 0. Bug tasks come from A1 to A3 if they find faults.

**Order.** Start with A1 to A3 and B2 in parallel with C1. Then C2 to C6 and D1 to D2 (roadmap order). Then E, F, D3 to D6 and G1. Blocked tasks wait for answers. Parallel implementers need worktree isolation and separate files (roadmap "Order and parallelism").

## 6. Open questions for the user

1. **Demo mode:** none (A), a shared read-only account (B), or a temporary account per visitor (C)? Recommendation: C, after the dashboard and planning slices, built on the A4 fixture. **Resolved: C (ADR-0007).**
2. **Investments and venture** stay out (decision 2026-12-02)? Then FIRE (C7, F5) must use net worth instead of portfolios. Keep FIRE, or drop it? **Resolved 2026-12-06: keep FIRE; its "Saved" is net worth (ADR-0006).**
3. **Vehicles:** build them as asset accounts that count in net worth (G2), or skip them?
4. **Onboarding:** none, a dashboard checklist card (recommended), or a right-side panel like the demo?
5. **Theme:** add a Light, Dark or System choice? Today the app follows the system (`PRODUCT.md`).
6. **Notifications:** in-app only, using polling, for now? Email reminders would need Resend in each environment.
7. **Average tax rate widget:** wanted? The roadmap builds it only on request.
8. **Staging sample data:** may we seed one demo-like user on staging? That needs a remote D1 write, which is your action, not ours.

## 7. Risks

- **Server-dependent features.**
  - Upstream SSE (sync status, notifications) maps to a DO with WebSocket Hibernation; H3 starts with polling to avoid it.
  - AI and MCP/OAuth are large and outside this plan.
  - Passkeys need a Better Auth plugin and an `rpID` per environment.
  - Cron-based features (goals reached, recurring auto-record, demo cleanup) cannot run on staging, which has no crons. Prefer DO alarms; test crons locally.
- **Demo data reset.** Deletion must cover D1 rows, DO storage and sessions. A missed alarm leaves orphan users. Mitigation: a sweep in the daily cron on production, plus a test that counts rows after cleanup. Anonymous writes invite abuse: rate limit, an env kill switch, and maybe Turnstile (keys are the user's).
- **Production actions are the user's:**
  - remote D1 migrations (C5, D4 to D6, E1 to E4, G1, H3, I1);
  - secrets (Resend, OAuth, Turnstile);
  - enabling `POST /api/demo` in production;
  - seeding staging (Q8).
  - We prepare commands and stop.
- **Numbers that disagree** across pages are the demo's main data defect. A1 and its test guard against it. Later features (loans, vehicles) must update the same net worth definition.
- **Analytics cost.** 36 months of sample data (the demo has 2,360 transactions) may make per-request sums slow. PARITY section 11 lists pre-aggregates (P2). Watch A4 seed timings and C3/F2 response times.
- **Scope creep from the demo.** Each page has many controls. Tasks list only what "Done when" names; anything else becomes a PARITY row.
- **Overlap with existing plans.**
  - `kumo-foundation.md` (merged #69) owns the tokens and type scale that DS7 and B1 apply.
  - `sidebar-accounts-tree.md` (#76), `sidebar-footer-privacy.md` (#84) and `sidebar-rail-resize.md` (#85, on staging) already deliver the demo's sidebar, Hide amounts, collapse and resize. This plan adds nothing there except DS5 verification.
  - `transfer-edit.md` (#70) does not overlap.
  - The roadmap owns C1 to C7 and I1 to I3. This plan adds acceptance criteria and does not reorder them.

## Tests

- **Unit tests** (vitest; API and ledger in the workers pool, web in jsdom): money sums with several currencies, empty periods, refunds and splits, the A1 equality, the A2 delta rule, and tick generation (B3).
- **E2E** (Playwright): for each new page, the happy path, the empty state and the error state (`PageDataError`), at 375 and 1280, light and dark, with axe. Use the A4 fixture where a full account is needed.

## Data and money

- New tables (C5, D4 to D6, E1 to E4, G1, G2, H3) are D1 migrations under `packages/db`, applied locally. Remote application is the user's action.
- Amounts are TEXT, summed with big.js, and rounded once in `formatMoney`.
- Base-currency figures reuse the `refAmount` rules, with "≈" when converted.
- Writes that create or change transactions (A4, D2 "Mark paid", D6, E1, G1, I1) go through `LedgerDO`.

## Acceptance (verifier checklist, per task)

- [ ] The gate passes, plus e2e for UI and API changes.
- [ ] No floats on money: no `Number()` or `parseFloat` on amounts; big.js only.
- [ ] Ledger writes only through `LedgerDO`.
- [ ] shadcn only; no raw colours or `dark:` colour classes (`colour-rules.test.ts`).
- [ ] Every chart has a table; amounts go through `Money`, dates through `formatDate`.
- [ ] No sideways scroll at 375; names truncate after badges (DS1); controls are 44px on touch.
- [ ] Ported formulas cite upstream tests and keep the AGPL note.
- [ ] PARITY.md rows are updated in the same PR.
