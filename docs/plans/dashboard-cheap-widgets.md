# Dashboard: Recurring, Budget, Goals and Credit utilization widgets

| Branch                         | Cut from         | PR into   | Roadmap                                                              |
| ------------------------------ | ---------------- | --------- | -------------------------------------------------------------------- |
| `feat/dashboard-cheap-widgets` | `origin/staging` | `staging` | Phase 1.3 (`docs/plans/moneymatter-gap-roadmap.md`, owner's roadmap) |

## Goal

The dashboard gets four more widgets. Each one is built from data the API already has, plus two small API fields:

- **Recurring (next 30 days):** what goes out and comes in from today to 30 days ahead. A bar chart shows the money per day, and a table lists each payment. A payment that is overdue or due within three days gets a badge.
- **Budget:** this month's budget lines. Each line shows a progress bar of spent against budgeted. An overspent line says so in words and with a minus sign, not only in colour.
- **Goals:** each active goal's progress toward its target, and its target date.
- **Credit utilization:** how much of the credit limits is in use, as one bar for all accounts, then a table with a row per account that has a limit. A "Credit limit" field in the account form makes this widget usable.

The branch also clears the follow-up nits from PR #111. The free cell at 2560px gets the Recurring widget, and all eight widgets get a place at 1, 2, 3 and 4 columns.

Out of scope (Phase 2 or later): Balance trend, Categories watchlist, FIRE, Customize, multi-month periods, budget pace ("ahead of plan"), upstream's "% of income" summary for subscriptions, and reached-goal toggles. Each of these needs a new API or user preferences.

## Constraints

Every brief for this branch repeats these rules:

- **Upstream is a behaviour spec, not code.** The files below are read-only references. No code is copied from them:
  - `legacy/moneymatter/packages/frontend/src/components/widgets/{upcoming-payments-strip.ts,subscriptions-overview.vue,budget-widget.vue,goals-widget/index.vue,credit-utilization-widget.vue}`
  - `common/utils/account-balance.ts` (`computeCreditUsed`)
  - The new lib files say in a one-line comment which upstream widget their rules follow. `NOTICE.md` already covers ported rules ("Modifications"), so it does not change.
- **shadcn only.** Every component this plan needs is already in `apps/web/src/components/ui`: `card`, `chart`, `table`, `badge`, `progress`, `popover`, `tooltip`, `button`, `field`, `input`. No file in `components/ui/` changes. A new colour on `Progress` comes from a class on its root (`*:data-[slot=progress-indicator]:bg-…`), never from editing `progress.tsx`.
- **Charts** use only shadcn `Chart` (Recharts) and follow the Chart Text Rule: every chart has a table next to it with the same figures. Set `accessibilityLayer={false}`, give the container `role="img"` and an `aria-label`, and put a `formatter` on every tooltip (`test/amount-output.test.ts`).
- **Colour:** Kumo semantic tokens only. No palette classes, no hex values and no `dark:` colour classes (`test/colour-rules.test.ts`). The meaning of each colour:
  - `chart-income`: income, or low utilization.
  - `chart-expense`: over budget, over 70% utilization, or overdue.
  - `chart-warning`: due soon, or 40–70% utilization.
  - `chart-neutral`: an ordinary payment.
  - Goals keep the default brand `Progress`, as on the Goals page.
- **Money:**
  - Amounts are decimal strings, and all arithmetic on them goes through big.js. Amounts are shown only through `Money`.
  - A percent becomes a JS number only after big.js has rounded it, and only for `formatPercent` or `formatChangePercent`.
  - Chart plot values may be `Number(…)`, but only for drawing.
- **Hide amounts** moves nothing at any width:
  - Amounts sit in boxes whose width never depends on the amount (`table-fixed` columns, `AMOUNT_BOX`, or the width of a line).
  - Progress follows the Goals rule. While amounts are hidden, every bar is an empty `fill` track with no value and `aria-valuetext="progress hidden"`, and its percent box stays empty.
  - Status words that give the amount away ("over budget", "over limit") go too, as Budget's "overspent" does. The status line keeps its height.
  - Dates, counts and the "overdue" and "due" badges stay.
- **Time zones:** "today" is `useLocalToday()`, or the loader's `loadedOn` until hydration, as on Recurring. Overdue is `overdueBefore(today, loadedOn)`. Nothing that depends on the user's date is rendered differently by the server and the first client render.
- **Checks:**
  - Every commit passes `pnpm -F @mt/web exec tsc --noEmit && pnpm -F @mt/web test`.
  - Commits that touch the API or ledger also pass `pnpm -F @mt/api test` and `pnpm -F @mt/ledger test`.
  - Before the PR, run `pnpm format:check && pnpm typecheck && pnpm test && pnpm -F @mt/web e2e`, on your own `E2E_PORT` with its origin in `TRUSTED_ORIGINS`. Run `pnpm format` after typecheck.
- **Comments** describe the current code.
- **Seed changes are a hard stop.** Step 2 edits `.claude/skills/review-env/seed.mts`, so the user merges this PR, as with #111.

## Facts found on `origin/staging` (60e41d8)

1. **Dashboard grid.** `components/dashboard/dashboard-grid.tsx` places 4 widgets from `DASHBOARD_LAYOUT`:
   - Container steps: `@3xl/dashboard` (2 columns), `@6xl/dashboard` (3 columns), `@min-[120rem]/dashboard` (4 columns).
   - Rows: `grid-rows-[auto_auto_1fr]` at 2 columns, `[auto_1fr]` from 3.
   - At 4 columns, row 2, column 3 is free.
2. **Dashboard route.** `routes/_app/dashboard.tsx` loads `getOverviewFn`, `listCategoriesFn`, `listTransactionsFn`, `listAccountsFn`, `listTagsFn` and `listPayeesFn`. It keeps `LATEST_COUNT * 2` transactions, with `LATEST_COUNT = 5`.
3. **Recurring.**
   - `routes/_app/recurring.tsx` returns `loadedOn: new Date().toISOString().slice(0, 10)`.
   - `lib/upcoming.ts` has `addDays`, `overdueBefore`, `isOverdue` and `upcomingOccurrences(rules, before, through)`. That function lists every unrecorded occurrence of active rules from `nextDate`, overdue ones included.
   - `RecurringPanel` shows the next 30 days as `upcomingOccurrences(rules, overdueFrom, addDays(today ?? loadedOn, 30))`.
   - `RecurringPaymentDto.amount` is in the account's currency. No base-currency value exists.
4. **Budget.**
   - `GET /api/budget?month=` (`getBudgetFn`) returns `BudgetDto`. Each line has `assigned`, `carriedIn`, `spent` and `remaining`, all in the base currency. The DTO also has `unbudgeted` and `totals`.
   - Budget's list layout spells out "overspent" and drops the word while amounts are hidden (`budget-view.tsx:457`).
5. **Goals.**
   - `GET /api/goals` (`listGoalsFn`) returns `GoalDto` with `backed`, `targetAmount`, `percent` (whole, capped at 100), `progress` (`no_accounts | in_progress | reached | overdue`), `status`, `targetDate`, `monthlyNeeded` and `accounts[].rateMissing`.
   - `goals-panel.tsx` holds `PROGRESS_TEXT` and `PROGRESS_HIDDEN` and implements the hidden-progress rule (DESIGN.md, Money → Hide amounts).
6. **Credit limit: no D1 migration is needed.**
   - `accounts.credit_limit` and `accounts.ref_credit_limit` (TEXT, default `'0'`) have existed since migration 0000.
   - `GET /api/accounts` already returns whole rows, so the JSON carries `creditLimit` and `refCreditLimit`. `AccountDto` (`packages/shared/src/index.ts:9`) does not declare them.
   - `POST /api/accounts` accepts `creditLimit`, but sets `refCreditLimit` to the same number with no conversion (`apps/api/src/routes/accounts.ts:95`). That is wrong for an account in a currency other than the base.
   - `PATCH /api/accounts/:id` cannot change the limit.
   - When the base currency changes, `revalueUser` (inside `LedgerDO`, through `applyRevalue` in `packages/ledger/src/revalue.ts`) leaves `ref_credit_limit` alone.
   - No web code reads the limit. PARITY.md row 107: "limit kredytowy tylko w API (przy tworzeniu), brak w `AccountDto` i UI".
7. **Upstream behaviour (spec only):**
   - **Recurring strip:**
     - 30 day buckets from today. Each occurrence is converted to the base currency, and one that cannot be converted is skipped.
     - An overdue payment is counted on today.
     - "Due soon" is within 3 days, and overdue beats due soon.
     - Month-end anchors do not drift.
     - Income and outflow are kept apart, and the headline is the total going out.
   - **Budget:**
     - The headline is "{amount} left" or "{amount} over".
     - It shows the share spent and the days left in the period.
     - There is an optional "most overspent first" sort.
   - **Goals:**
     - Active goals come first, and reached goals are hidden unless switched on.
     - Each row shows "{saved} of {target}", the status and the target date.
   - **Credit utilization:**
     - Accounts counted: active, not excluded, and `creditLimit > 0`.
     - For a manual account, used = −balance when the balance is below 0, else 0.
     - Utilization is used ÷ limit, capped at 100.
     - Bands: below 40% income colour, 40–69% warning, 70% and over expense colour.
     - The total is Σ base used ÷ Σ base limit.
     - Rows are sorted by utilization, highest first.
     - Empty state: "No accounts with credit limits".
8. **PR #111 nits** (from its "Follow-up nits" list), each with its place:
   - `expenses-structure-widget.tsx:21` says "spans two columns from 2 columns on".
   - `docs/plans/dashboard-grid.md:114` says "Analytics stays the same", and its Acceptance item at line 451 says "Analytics looks and behaves as before".
   - `latest-transactions-widget.tsx`: the amount column is `AMOUNT_COLUMN` (11rem), the date sits under the amount, and tag names are only in `title`.
   - `cash-flow-table.tsx:128`: In's 10rem box is left-aligned in the two-line statement, so In amounts of different lengths do not line up.
   - `net-worth-widget.tsx:95`: month names wrap at 320px.
   - `e2e/dashboard-layout.spec.ts`: the 1280px and 2560px tests call `expectLayout` again after `expectCashFlowBeside`, which is one extra page load each.
   - `test/hide-amounts.test.tsx:32`: `describe('Money colour')` belongs in `components.test.tsx`.
   - `seed.mts`:
     - Every transaction is at `T09:00Z` (`at()`, line 111).
     - `newest` sorts by day only (line 351), so on the 1st and 2nd of a month "Lidl" lands on the salary.
   - `sidebar-resize-handle.tsx:65`: the focus line is the handle's `::after`. `sidebar-resize.spec.ts:119` checks only its computed width, not that it can be seen.

## Decisions

These are made in this plan. The designer can change the shapes in the shape round, but not the data rules.

1. **No D1 migration.** The credit limit columns exist (Fact 6).
2. **Credit limit API (an opus step, through `LedgerDO`).**
   - `AccountDto` gains `creditLimit: string` and `refCreditLimit: string`.
   - `POST /api/accounts` converts the limit to the base currency at today's rate (`computeRefAmount`). A request may also send `refCreditLimit`, as it may send `refInitialBalance`.
   - `PATCH /api/accounts/:id` accepts `creditLimit`. It calls a new `LedgerDO.setCreditLimit({ accountId, creditLimit })`, which writes both columns inside the DO's serial queue.
   - `revalueUser` and `applyRevalue` also recompute `ref_credit_limit` at today's rate when the base currency changes. With no rate, the old value is kept and the account counts in `skipped`.
   - Why the DO: the `ref*` mirrors "move together with their native fields". A limit change that runs while a revaluation is going on must not be overwritten by a mirror computed from the old limit.
3. **Recurring base amount (a small API step).**
   - `RecurringPaymentDto` gains `refAmount: string | null`: the amount in the base currency at the latest stored rate on or before today (`refConverter(db, userId).convert({ …, time: new Date() })`).
   - It is `null` when no rate is stored. Without a base currency it equals `amount`.
   - Every route that returns the DTO fills it in, so `toDto` becomes async or takes a converter.
   - The chart sums `refAmount`. An occurrence with a `null` value is listed in its own currency with "No exchange rate, not in the chart", which is upstream's skip, made visible.
4. **Recurring window.** It runs from today through today + 30, the same as the 30-day choice on the Recurring page, so the two agree. The chart has 31 day bars, today first.
   - **Overdue:** every unrecorded overdue occurrence is listed with its own date and an "overdue" badge, as Recurring lists them. The chart puts its amount on today's bar, as upstream does.
   - **Due:** not overdue, and dated within 3 days of the user's today. Before hydration, "due" is not shown at all. Its badge sits in a fixed slot, so its arrival after hydration moves nothing.
   - **Overdue beats due** on a shared day.
5. **Budget line figures**, in big.js, in `lib/budget-progress.ts`:
   - budget = assigned + carriedIn.
   - share = spent ÷ budget × 100, rounded half-up to 1 decimal, and `null` when budget ≤ 0.
   - A line is over when `remaining < 0`. Its bar is full, its share stays as text (for example "120%"), and "over budget" is spelled out before the Left amount.
   - Spending below 0 (refunds) gives 0%.
   - **Order:** lines over budget first (most negative `remaining` first), then the rest by share, highest first.
   - The widget shows at most 6 lines, then "{n} more on Budget".
6. **Goals.** Only goals with `status === 'active'` show.
   - **Order:** `overdue`, then `in_progress` by target date (soonest first; none last), then `no_accounts`, then `reached`. Ties go by name.
   - The widget shows at most 6, then "{n} more on Goals".
   - `PROGRESS_TEXT` and `PROGRESS_HIDDEN` move from `goals-panel.tsx` to `lib/goal-progress.ts`, so the page and the widget share them.
7. **Credit utilization**, in `lib/credit-utilization.ts`:
   - Rows are accounts that are `active`, not `excludeFromStats`, and have `creditLimit > 0`, whatever their type (as upstream).
   - used = −currentBalance when below 0, else 0.
   - share = used ÷ limit × 100, rounded half-up to 1 decimal. It is not capped, so 112% shows as "112%" with "over limit".
   - Bands by share: below 40 (`chart-income`), 40 to below 70 (`chart-warning`), 70 and over (`chart-expense`). The share is always printed, so the colour only repeats it.
   - The total is Σ base used (from `refCurrentBalance`) ÷ Σ `refCreditLimit`, with no total when Σ limit is 0.
   - Rows are sorted by share, highest first, then by name.
8. **Credit limit field.** "Credit limit" goes into the account form and the Edit account panel.
   - It is shown for the Credit card and Overdraft types. Another type keeps a non-zero limit, read-only, with a note.
   - It is optional, defaults to 0, and takes the same decimal input as "Opening balance".
   - The designer settles the shape. This is the smallest UI that lets a user fill the widget. Open question 1 asks whether it moves to its own PR.
9. **What the widgets follow.** Budget follows the dashboard's month (`MonthNav`). Recurring, Goals and Credit utilization show now, whatever the month, and their captions say so, as "Most recent, all months" does on Latest transactions.
10. **Places (all eight).** Placement keeps DOM order equal to reading order. The new widgets come after Expenses structure in the order Recurring, Budget, Goals, Credit utilization. NW is Net worth, LT Latest transactions, CF Cash flow, ES Expenses structure, RC Recurring, BU Budget, GO Goals and CU Credit utilization.

    | Columns | Rows                                      |
    | ------- | ----------------------------------------- |
    | 1       | NW / LT / CF / ES / RC / BU / GO / CU     |
    | 2       | NW NW / LT CF / ES CF / RC BU / GO CU     |
    | 3       | NW LT CF / ES ES CF / RC BU BU / GO GO CU |
    | 4       | NW NW LT CF / ES ES RC CF / BU BU GO CU   |
    - At 4 columns RC fills the free cell beside Cash flow and is `self-start` there, like ES, so a 12-month Cash flow does not stretch it.
    - The rows below Cash flow are implicit `auto` rows, and their cards stretch to the row (panels fill), so they end together.
    - The designer may switch a bottom row to `self-start` if one card is far shorter than its neighbour.

11. **Latest transactions.**
    - The amount column becomes the Transactions "Two lines" shape:
      - a `[--amount-box:7.5rem]` box in an 8.5rem column (`w-34`);
      - `Money` with `fit="var(--amount-box)" wrap`, spanning both lines of the row;
      - the date moves into the caption ("{category or account} · {date}", the date in `<time>`).
    - That frees 2.5rem for titles at every width.
    - The design bound for this widget becomes 11 digits, the bound for a single transaction on Transactions. Today it is 12 digits at the floor, and that guarantee is dropped here. Open question 2 asks whether to use 8.5rem instead and keep 12 digits.
    - The "+N" badge and the narrow count badge become `Popover` triggers (the Badge as a `button`, 24px target, 44px on coarse pointers) listing every tag of the row. This makes the names reachable by keyboard and touch. A named badge keeps its `title`.
    - From 3 columns (`@6xl/dashboard`) the widget shows 6 lines, and 5 below that. The 6th line is rendered always and hidden below 3 columns, in both row layouts. The loader keeps `6 * 2` transactions.
12. **Cash flow two-line statement.** In's box takes the width of the widest In amount of the table's months, capped at 10rem.
    - In's amount is right-aligned in it, so the In figures form a column from month to month. The box still starts 8px after "In".
    - The width comes from a pure helper next to `Money` (`moneyWidthEm(amount, currency, opts)` in `money.tsx`, from the same `budgetEm`). It is computed from the real amounts whether they are shown or hidden, so Hide amounts never changes the box.
    - While hidden, "••••" sits at the box's left edge, so its position gives no hint of the amount's length. Out's and Net's boxes are anchored at the row's right edge and do not depend on In's box.
13. **Net worth at 320px.** Below a 21rem table, the month-end table becomes the two-line list Expenses structure uses: the month on the first line and the amount under it, in a box as wide as the row. Month names never wrap, and the amount keeps its 12-digit box.

## Changes

All paths are under `apps/web/src/` unless noted. **UI** marks work for the designer (shape before the implementer, polish after). **API/DB** marks work for the implementer alone. **Opus** marks the step that goes through `LedgerDO`.

### `packages/shared/src/index.ts` (API/DB)

- `AccountDto`: add `creditLimit: string` and `refCreditLimit: string` (decimal strings; `'0'` = no limit).
- `RecurringPaymentDto`: add `refAmount: string | null`, with a doc comment naming the rule from Decision 3.
- **Consumers:** the type changes break every test fixture that builds these DTOs. `AccountDto` fixtures are in 7 files under `apps/web/test` (`sidebar`, `hide-amounts`, `dashboard-widgets`, `filter-bar`, `components`, `account-groups`, `forms`, 18 objects). `RecurringPaymentDto` fixtures are in `forms.test.tsx`, `lib.test.ts` and `apps/api/test/api.test.ts`. Add the fields there; do not make them optional.

### `apps/api/src/routes/recurring.ts` (API/DB)

- Every response fills `refAmount` (Decision 3). Build one `refConverter` per request, not one per rule.

### `apps/api/src/routes/accounts.ts`, `apps/api/src/ledger-do.ts`, `apps/api/src/lib/revalue.ts`, `packages/ledger/src/revalue.ts` (API/DB, **opus**)

- **Create:**
  - `createBody` gains optional `refCreditLimit`.
  - If it is absent and the account needs conversion, `refCreditLimit = computeRefAmount(…, amount: creditLimit, time: now)`.
  - With no base currency, the mirror equals the limit.
  - A limit of `'0'` needs no rate.
- **Patch:**
  - `patchBody` gains `creditLimit: moneyString` (zero or more). When it is present, the route calls `c.env.LEDGER.getByName(userId).setCreditLimit({ accountId, creditLimit })` before the metadata update.
  - A missing rate is a 422, `validation_error`, as `computeRefAmount` gives.
  - Other fields keep the direct D1 update.
- **`LedgerDO.setCreditLimit`:** inside `#serial`, read the account (404 when it is not the user's), convert at today's rate, then make one `UPDATE accounts SET credit_limit = ?, ref_credit_limit = ?, updated_at = ? WHERE id = ? AND user_id = ?`. Balances and `version` are left alone.
- **Revalue:**
  - `ApplyRevalueInput` gains `refCreditLimit: string`, and the account `UPDATE` in `applyRevalue` sets `ref_credit_limit` with the other mirrors.
  - `revalueUser` converts `account.creditLimit` at `new Date()`. When the rate is missing, it passes the old value and counts the account in `skipped`.

### `components/account-form.tsx`, `components/account-panels.tsx` (UI)

- Add the "Credit limit" field (Decision 8). The panel sends `creditLimit` only when it changed. The 422 for a missing rate shows through the existing `FormError`, with the same text as the opening-balance case.

### New: `lib/payment-days.ts`

Pure, using big.js, no React.

- `paymentDays(occurrences: Occurrence[], from: string, through: string, today: string | null): PaymentDay[]` returns one entry per day from `from` to `through`.
  - Each entry is `{ date, out: string, in: string, state: 'overdue' | 'due' | null, unconverted: number }`.
  - An overdue occurrence counts on `from`.
  - `due` is set only when `today !== null` and the date is ≤ `addDays(today, 3)`.
  - Sums come from `refAmount`. An occurrence with `refAmount === null` adds to `unconverted` instead.
- `DUE_SOON_DAYS = 3`.
- One-line comment: the rules follow MoneyMatter's upcoming-payments strip.
- It reuses `addDays` and the `Occurrence` type from `lib/upcoming.ts`, which keeps its current exports (consumer: `recurring-panel.tsx`).

### New: `lib/budget-progress.ts`

- `lineProgress(line: BudgetLineDto): { budget: string; share: number | null; over: boolean }` (Decision 5).
- `dashboardLines(lines, max = 6): { shown: BudgetLineDto[]; more: number }`: the order from Decision 5.

### New: `lib/goal-progress.ts`

- Moved from `goals-panel.tsx`: `PROGRESS_TEXT` and `PROGRESS_HIDDEN`.
- New: `dashboardGoals(goals, max = 6): { shown: GoalDto[]; more: number }` (Decision 6).
- **Consumer:** `goals-panel.tsx` imports the moved strings. It renders exactly what it renders today.

### New: `lib/credit-utilization.ts`

- `creditUsed(balance: string): string`.
- `utilizationShare(used: string, limit: string): number | null`.
- `utilizationBand(share: number): 'low' | 'medium' | 'high'`.
- `creditRows(accounts: AccountDto[]): CreditRow[]`, sorted.
- `creditTotal(rows): { used: string; limit: string; share: number | null }`, in the base currency from the `ref*` fields.
- One-line comment: the rules follow MoneyMatter's credit utilization widget.

### `components/money.tsx` (shared; every amount in the app)

- Export `moneyWidthEm(amount: string, currency: string, opts?: { flow?; change?; code?; exact? }): number`. It formats as `Money` would and returns `budgetEm(text)`.
- `Money` itself does not change.
- **Consumers of `money.tsx`:** every component that shows an amount. Only `cash-flow-table.tsx` uses the new export. `test/amount-output.test.ts` must pass unchanged, since `formatMoney` stays inside `money.tsx`.

### `components/cash-flow-table.tsx` (shared with Analytics) (UI)

- Two-line statement only (25rem to 41.5rem): In's `AmountBox` gets `style={{ '--in-box': `min(10rem, ${maxEm}em)` }}` on the table and `@min-[25rem]:@max-[41.5rem]:w-(--in-box) …:text-right` (Decision 12). The em value is measured at the caption size the In amount uses.
- While hidden, the In box's content is left-aligned.
- The other layouts are unchanged.
- **Consumers:** `dashboard/cash-flow-widget.tsx` (Dashboard) and `analytics-cards.tsx` `CashFlowCard` (Analytics, where the same two-line shape shows from 25 to 41.5rem). Both are checked.

### New: `components/dashboard/meter.tsx` (UI)

`Meter({ label, share, tone, hidden })` wraps the shadcn `Progress`. Budget, Goals and Credit utilization all use it.

- **Tone** (a root class): `income | warning | expense | brand`, mapped to `*:data-[slot=progress-indicator]:bg-chart-…` and the `bg-fill` track. `brand` keeps the defaults.
- **Value:** `Math.min(share ?? 0, 100)`. Over 100 the bar is full and the text carries the figure.
- **Percent box:** a fixed `w-16` box at the line's end, `tabular-nums`, with `formatPercent(share)`. Empty while hidden.
- **Hidden:** `value={null}`, `bg-fill`, `aria-valuetext="progress hidden"`, no tone (the Goals rule).
- **Accessible name:** `aria-label={label}` (for example "Food: share of budget spent"), and `aria-valuetext={formatPercent(share)}` when shown.

### `components/dashboard/widget-card.tsx` (UI)

- `WidgetLink.to` adds `'/recurring' | '/budget' | '/goals'`. `search` stays `{ month }`, which Budget uses.
- **Consumers:** all eight widgets.

### New: `components/dashboard/recurring-widget.tsx` (UI)

- Title "Recurring". Action: `WidgetLink` to `/recurring`, "Open recurring".
- **Props:** `rules`, `accounts`, `loadedOn`. Inside: `today = useLocalToday()`, `from = today ?? loadedOn`, `through = addDays(from, 30)`, `before = overdueBefore(today, loadedOn)`, and `occurrences = upcomingOccurrences(rules, before, through)`.
- **Headline:**
  - The caption is "Next 30 days".
  - The figure is the total going out: `Money flow="out"` of Σ day `out`, in the base currency, `fit="100cqi" fitMin="14px"`, on a fixed line.
  - A second, caption-sized line: "{n} payments · {m} overdue". The overdue part is left out when m is 0. Counts are not amounts, so they stay while hidden.
- **Chart:** a shadcn `BarChart` of `paymentDays(…)`, `className="h-32"`.
  - Series `out` with a `Cell` fill per day: overdue → `chart-expense`, due → `chart-warning`, else `chart-neutral`.
  - Series `in`: `chart-income`.
  - X axis: the day as "4 Dec", `interval="equidistantPreserveStart"`, with today's tick reading "Today".
  - `minPointSize={2}` on non-zero days, so small payments show beside rent.
  - Tooltip `formatter` through `Money`.
  - `accessibilityLayer={false}`, `role="img"`, `aria-label="Recurring payments by day, next 30 days"`.
- **Table:** "Recurring payments in the next 30 days", `table-fixed`, one row per occurrence, in the order of `upcomingOccurrences`.
  - **Date:** `w-26`, `<time>`, then the status badge in a fixed slot under it: `Badge variant="danger"` "overdue", or `variant="warning"` "due".
  - **Name:** free width. The rule's name, truncated with a `title`, and the account under it in caption style.
  - **Amount:** `AMOUNT_COLUMN`, right.
    - Normally `Money flow` of `refAmount` in the base currency.
    - With `refAmount === null`: `Money` of `amount` in the account's currency, and the caption "No exchange rate, not in the chart".
  - Below a 24rem table it becomes the existing "Date and amount, then name" list shape (DESIGN.md, Tables).
- **Empty states:**
  - No rules: "No recurring payments yet.", with the link "Add one on Recurring".
  - Rules, but nothing in the window: "Nothing is due in the next 30 days." (the Recurring page's words). No chart and no table.
- **Note under the table** when `unconverted > 0`: "{k} payments in other currencies are not in the chart: no exchange rate is stored yet."

### New: `components/dashboard/budget-widget.tsx` (UI)

- Title "Budget". Action: `WidgetLink` to `/budget` with `{ month }`, "Open budget".
- **Props:** `budget: BudgetDto | null`, `month`.
- **Headline:**
  - The caption is `monthLabel(month)`.
  - The figure is `Money` of `totals.remaining` (a level: red with "−" when below 0), `fit="100cqi" fitMin="14px"`.
  - The words after it are "left", or "over budget" when below 0. While hidden, "left" shows for every budget, so the words do not give it away.
  - A second line holds a `Meter` for the totals (spent ÷ (assigned + carriedIn)).
- **Lines:** a table "Budget lines", `table-fixed`, one row per line from `dashboardLines`.
  - The row header is the name (truncated with a `title`), with the `Meter` on the line under it and its percent at the bar's end.
  - Spent is `Money` in `AMOUNT_COLUMN`, with "of {budget}" `Money` in caption style under it.
  - Left is `Money` in `AMOUNT_COLUMN`. On an over line, "over budget" is spelled out before it (gone while hidden).
  - Below a width the designer picks (about 30rem), the row takes the statement shape (DESIGN.md, Tables): name and bar, then "Spent … of …" and "Left …" on lines of their own.
  - Tone is `expense` when over, `warning` from 80% (DESIGN.md: "near a limit"), else `income`.
- **"{n} more on Budget"** is a link when `more > 0`.
- **"Not in any line: {Money}"** shows in caption style when `unbudgeted ≠ 0`.
- **Empty and error states:**
  - No lines: "No budget for {month label}.", with "Set up a budget" linking to `/budget?month=`.
  - `budget === null`: "The budget could not be loaded." The other widgets still render.

### New: `components/dashboard/goals-widget.tsx` (UI)

- Title "Goals". Action: `WidgetLink` to `/goals`, "Open goals".
- **Props:** `goals`.
- A caption above the list: "Active goals". A `ul` named "Active goals" holds one `li` per goal from `dashboardGoals`:
  - **Line 1:** the name (truncated, `title`), and the status text from `PROGRESS_TEXT` at the right (`PROGRESS_HIDDEN` while hidden, except "No accounts linked").
  - **Line 2:** `Meter` with tone `brand`, its share `goal.percent`, and the label "{name}: progress".
  - **Line 3:** "{backed} of {target}". Each amount is `Money` in the goal's currency, in a box as wide as the line less its words, as on the Goals cards.
  - **Line 4** (only with a target date): "Target {formatDate}" in `<time>`.
  - When any linked account has `rateMissing`, a caption on the item says "An account has no exchange rate yet and counts as zero."
- From a 36rem panel the list has 2 columns (`@xl`), as upstream does.
- **"{n} more on Goals"** is a link when `more > 0`.
- **Empty:** "No active goals.", with "Set a goal" linking to `/goals`.

### New: `components/dashboard/credit-utilization-widget.tsx` (UI)

- Title "Credit utilization". Action: `WidgetLink` to `/accounts`, "Open accounts".
- **Props:** `accounts`, `currency` (base).
- **Headline:**
  - The caption is "In use now".
  - The figure is the total share as text (`text-3xl`, `formatPercent`). It is "—" with an sr-only "no limit" when there is no total.
  - Then "{used} of {limit}" (`Money`, base currency) on a fixed line.
  - Then a `Meter` with the band's tone.
  - "over limit" is spelled out after the share when it is ≥ 100.
  - While hidden, the share, the meter and "over limit" are hidden (the Goals rule).
- **Table:** "Credit accounts", `table-fixed`, one row per `creditRows` account, in the account's own currency.
  - Account: row header, `AccountAvatar` plus the name, truncated with a `title`.
  - Used: `Money`, `AMOUNT_COLUMN`.
  - Limit: `Money`, `AMOUNT_COLUMN`, from `@2xl` only. Below that it becomes "of {limit}" in caption style under Used.
  - Share: a `Meter` over the row's second line, its percent in `w-16`.
  - Below 24rem the row becomes a two-line list shape (name and share, then the amounts).
- **Empty:** "No accounts with a credit limit.", with "Set a limit on Accounts" linking to `/accounts`.

### `components/dashboard/latest-transactions-widget.tsx` (UI)

- `LATEST_COUNT` is now 6, and `LATEST_NARROW_COUNT = 5`. The 6th item's row gets `hidden @6xl/dashboard:table-row`, and in the narrow (`@max-[24rem]`) row layout `@6xl/dashboard:block`. The implementer checks both layouts in the browser.
- The amount column, the date in the caption and the tag popovers follow Decision 11.
  - `NARROW_ROW` and `NARROW_TEXT` stay for the third-line layout below 24rem, but the date is now in the caption, so the third line holds only the amount.
  - The designer confirms whether the narrow third line is still needed at 7.5rem.
- `MoreTags` and the narrow count badge become `<Popover><PopoverTrigger asChild><Badge asChild variant="outline"><button type="button" aria-label="{n} more tags: …">`.
  - The popover lists every tag of the row as a list of outline badges.
  - Esc closes it and focus returns to the trigger (Radix default).
  - Each trigger is one Tab stop, so at most 6 extra Tab stops per page.
- **Consumer:** `routes/_app/dashboard.tsx` reads `LATEST_COUNT` for the loader slice.

### `components/dashboard/net-worth-widget.tsx` (UI)

- Below a 21rem table, the month-end table takes the Expenses structure list layout (Decision 13): `@container` on the table wrapper, then `@max-[21rem]:block`, a sr-only header, and the row as `grid` with the month in row 1 and the amount in row 2 at full width.

### `components/dashboard/expenses-structure-widget.tsx`

- Line 21, comment: "On the Dashboard the card spans two columns from 3 columns on and keeps its own height (`self-start`)."

### `components/dashboard/dashboard-grid.tsx` (UI)

- `DashboardWidgetId` adds `'recurring' | 'budget' | 'goals' | 'credit-utilization'`.
- `DASHBOARD_LAYOUT` in DOM order, with literal classes (Decision 10). Suggested place strings; the implementer verifies them with the layout spec:
  - recurring: `@min-[120rem]/dashboard:col-start-3 @min-[120rem]/dashboard:row-start-2 @min-[120rem]/dashboard:self-start`
  - budget: `@6xl/dashboard:col-span-2`
  - goals: `@6xl/dashboard:col-span-2 @min-[120rem]/dashboard:col-span-1`
  - credit-utilization: `''`
  - The four existing entries are unchanged. Auto-placement fills the rest in DOM order; check that it gives the table in Decision 10 at every column count.
- Update the doc comment's layout list to the table in Decision 10.

### `components/dashboard-view.tsx`

- New props: `budget`, `goals`, `rules`, `loadedOn`. Render the four new widgets.
- The "Add an account first…" state is unchanged.

### `routes/_app/dashboard.tsx`

- Add `getBudgetFn({ data: { month: deps.month } })`, `listGoalsFn()` and `listRecurringFn()` to the `Promise.all`.
- Return `loadedOn: new Date().toISOString().slice(0, 10)`, with the comment from `recurring.tsx` explaining why it must stay the UTC date.
- Pass the new data to `DashboardView`.

### `components/sidebar-resize-handle.tsx` (app shell, UI; timeboxed to 1 hour)

- Reproduce: Tab to "Sidebar width" at 1280px in light and dark, screenshot the edge, and check `document.elementFromPoint` at the `::after` line's centre.
- If the cause is a class (clipping by an ancestor's `overflow`, the page panel's stacking above `z-20`, or the ring colour on the frame), fix it in this file and tighten the e2e check (see Tests).
- If it needs a change in `components/ui/sidebar.tsx`, stop and list it as a follow-up in the PR. That file is out of scope here.

### `.claude/skills/review-env/seed.mts` (hard stop: the user merges)

- `at(day)` becomes `at(day, index)`: `T09:${mm}:00Z`, from a per-day counter in creation order, so same-day transactions have distinct, increasing times.
- `created` records the time and type.
- `newest` sorts by time, newest first, and picks the labelled rows from expenses only. The salary never gets a payee.
- Data for the new widgets:
  - `creditLimit: '3000.00'` on the Overdraft line, with a −1,200 balance.
  - One EUR recurring payment on Holiday savings. Locally its `refAmount` is `null` when no EUR→PLN rate is stored, which exercises the "not in the chart" note.
  - A Transport line already over budget (kept).
  - `--extreme`:
    - a credit card with an 11-digit limit and a 12-digit balance below zero;
    - a budget line with 11-digit assigned and spent amounts;
    - a goal with a 12-digit target;
    - a daily recurring rule, so 31 rows fill the window.
- Update `SKILL.md` to say what the seed now covers.

### Docs

- **`docs/plans/dashboard-grid.md`:**
  - Line 114: "**Analytics is unchanged** except the accepted two-line Cash flow table (from 25rem to 41.5rem, see `cash-flow-table.tsx`). Its two cards move out of `dashboard-view.tsx` into their own file."
  - Line 451: "Analytics looks and behaves as before, except the accepted two-line Cash flow table from 25rem to 41.5rem."
- **DESIGN.md:**
  - Layout, Grids: the eight-widget table (Decision 10) replaces the four-widget one. Remove "the free cell is the next slot".
  - Tables, Two lines: Latest transactions now has the 7.5rem amount, the date in the caption and tag popovers; it shows 6 lines from 3 columns.
  - Two-line statement: In is right-aligned in a box as wide as the widest In.
  - Money, "At the floor": Latest transactions' bound is 11 digits.
  - Money, Hide amounts: dashboard Budget, Goals and Credit utilization follow the Goals progress rule, and "over budget" and "over limit" go while hidden.
  - Chart: the Recurring chart's colours and ticks.
  - Inputs: the Credit limit field.
- **`docs/cloudflare-port/PARITY.md`** (Polish without diacritics, as the file uses):
  - Row 107: "limit kredytowy w `AccountDto`, formularzu konta i edycji (przez `LedgerDO`); `ref_credit_limit` przeliczany przy zmianie waluty bazowej". The status stays W toku if the account summaries are still missing.
  - Row 230: remove "wykorzystanie kredytu, cykliczne 30 dni" from the missing list, and add "budzet, cele" to the done list.
  - Section 9: note `refAmount` on `GET /recurring`.

## Steps

Write the tests in each step first. Each step is one or more commits that pass the checks in Constraints.

0. **Branch and baseline.** Cut `feat/dashboard-cheap-widgets` from `origin/staging`.
   - Seed review-env (`node .claude/skills/review-env/seed.mts <url>`, and again with `--extreme`).
   - Screenshot `/dashboard`, `/analytics`, `/accounts` and the sidebar edge at 320, 375, 1280, 1920 and 2560, light and dark.
1. **Nits with no UI change** (implementer):
   - `expenses-structure-widget.tsx:21` comment.
   - `dashboard-grid.md` lines 114 and 451.
   - Move `describe('Money colour')` from `test/hide-amounts.test.tsx` to `test/components.test.tsx`, unchanged.
   - `e2e/dashboard-layout.spec.ts`: `expectCashFlowBeside` loops `[12, 6]` and returns the 6M `{ box, grid }`, so the page ends on the 6M view. The 1280 and 2560 tests use its return value instead of calling `expectLayout` again.
2. **Seed** (implementer, hard stop): deterministic same-day times, labels on expenses only, and the new widget data. Check by running both seeds and reading Latest transactions on a 1st and a 2nd of a month. Set the test date with `--now` if the seed has one; otherwise read the code path.
3. **Recurring `refAmount`** (API/DB):
   - Tests first, in `apps/api/test/api.test.ts` "recurring payments": same currency as the base, a foreign currency with a stored rate (converted and rounded to the base decimals), no rate (`null`), and no base currency (equals `amount`), on GET, POST and PATCH.
   - Then `packages/shared` and `routes/recurring.ts`, and update the web fixtures.
4. **Credit limit through `LedgerDO`** (API/DB, **opus implementer**):
   - Tests first:
     - `api.test.ts` "accounts": POST with a limit in the base currency; in another currency with a rate (converted) and without one (422 unless `refCreditLimit` is sent); a limit of 0 needs no rate; PATCH `creditLimit` updates both columns, another user's account is a 404, and a negative value is a 422.
     - `ledger-do.test.ts`: `setCreditLimit` is serialized with `revalue` (start a revaluation, set a limit, and the final `ref_credit_limit` matches the new limit at the new base rate).
     - `packages/ledger/test/ledger.test.ts`: `applyRevalue` writes `ref_credit_limit`.
     - The settings test where the base currency changes: `refCreditLimit` follows the new base.
   - Then the code from Changes. `AccountDto` gains both fields; update the web fixtures.
5. **Credit limit field** (UI: designer shape → implementer):
   - Tests first: `test/forms.test.tsx` covers the field shown for Credit card and Overdraft, sent on create, sent on edit only when changed, and the 422 message.
   - Then `account-form.tsx` and `account-panels.tsx`.
6. **Pure libs** (implementer): `lib/payment-days.ts`, `lib/budget-progress.ts`, `lib/goal-progress.ts` (with the move from `goals-panel.tsx`), `lib/credit-utilization.ts` and `moneyWidthEm`. Unit tests come first (see Tests).
7. **Designer shape round** for the four widgets, the Latest transactions amount and tags, the Cash flow In box and the Net worth list at 320. The output is class-level notes per file in the plan's PR thread. The data rules in Decisions are fixed.
8. **`Meter` and `WidgetLink`** (UI): component tests first.
9. **Recurring widget** (UI): component tests first, then the widget.
10. **Budget widget** (UI): component tests first, then the widget.
11. **Goals widget** (UI): component tests first, then the widget. `GoalsPanel` tests pass unchanged after the string move.
12. **Credit utilization widget** (UI): component tests first, then the widget.
13. **Grid and route** (UI): update the `DashboardView` tests in `components.test.tsx` first (eight regions in DOM order), then `dashboard-grid.tsx`, `dashboard-view.tsx` and `routes/_app/dashboard.tsx`.
14. **Latest transactions** (UI): tests first (6 items, the date in the caption, a popover with all tags reachable by keyboard), then the widget and the loader slice.
15. **Cash flow In box** (UI, shared with Analytics): tests first (the In box's inline width from the widest In; unchanged while hidden), then `cash-flow-table.tsx`. Check Analytics at the same widths as step 0.
16. **Net worth at 320** (UI): test first, then the widget.
17. **Sidebar handle ring** (UI, timeboxed): reproduce, fix, and tighten `sidebar-resize.spec.ts`, or record it as out of scope in the PR.
18. **e2e** (tester): update and add the specs under Tests. Time each test, and split any that takes 10s or more.
19. **Docs**: DESIGN.md and PARITY.md.
20. **Designer polish, then review.** Take after screenshots at step 0's widths and modes with both seeds. Then the verifier and ui-critic run (the colour grep, no `components/ui` edits, no new dependency, money through big.js), then the full checks, then the PR into `staging`. The PR body asks the user to merge it because of the seed change.

## Tests

### Unit (vitest; web in jsdom, API and ledger in the workers pool)

`test/payment-days.test.ts`:

- A monthly payment due in 10 days lands on day 10, and the window has 31 days.
- A weekly payment repeats on 5 days.
- An overdue payment counts on day 0 with `overdue`, and its later occurrences keep their own days.
- `due` is set for days 0 to 3 only when `today` is known, and never before hydration (`today = null`).
- Overdue beats due on day 0, in either input order.
- Income goes to `in` and expenses to `out`.
- Sums use big.js: `'0.1' + '0.2'` gives `'0.3'`, and two 12-digit amounts lose no precision.
- A `null` `refAmount` counts in `unconverted` and in no sum.
- A Jan 31 monthly rule lands on Feb 28 and then Mar 31 (through `nextOccurrenceAfter`).

`test/budget-progress.test.ts`:

- Spent 120 of assigned 100 with carried-in 0 gives share 120 and `over`.
- Spent 50 of assigned 100 plus carried-in 50 gives 25.
- Assigned 0 with spent 10 gives share `null` and `over`.
- Spent −5 (refunds) gives 0.
- Shares round half-up to 1 decimal: 1/3 gives 33.3.
- `dashboardLines` puts over lines first, by most negative `remaining`, then the rest by share. It caps at 6 and returns `more`.

`test/goal-progress.test.ts`:

- The order is overdue, in progress by date (no date last), no accounts, then reached. Ties go by name.
- Paused and archived goals are left out.
- The cap is 6, with `more`.

`test/credit-utilization.test.ts`:

- A balance of −600 with a limit of 1000 gives used 600 and share 60, band `medium`.
- A balance of +50 gives used 0.
- A balance of −1,120 with a limit of 1,000 gives 112 (not capped), band `high`.
- Band edges: 39.9 is low, 40 is medium, 69.9 is medium, 70 is high.
- Archived, excluded and limit-0 accounts are left out.
- The total uses the `ref*` fields across two currencies.
- With no limits the total share is `null`.

`test/lib.test.ts`: add `moneyWidthEm` cases. `"USD 1,234.56"` equals `budgetEm` of the same text, and the result does not depend on the Hide amounts state.

`test/dashboard-widgets.test.tsx` (new blocks):

- **`Meter`:**
  - Shown: `aria-valuenow` capped at 100, the percent text, and the tone class.
  - Hidden: no `aria-valuenow`, `aria-valuetext="progress hidden"`, an empty percent box, and no tone class.
- **`RecurringWidget`:**
  - Rendered with fake timers set to a day whose `useLocalToday` differs from `loadedOn`.
  - It shows the headline "Going out" sum, one bar chart (`role="img"` with its name) and the table rows in order.
  - An overdue row gets the "overdue" badge.
  - A row due tomorrow gets "due" after hydration, and no badge in the server render (render with the hydrated flag off, then on).
  - The `null` `refAmount` row shows "No exchange rate, not in the chart" and the note under the table.
  - Both empty states.
- **`BudgetWidget`:**
  - The headline "left" and the "over budget" variants with "−" in the text.
  - The over line spells "over budget" and shows "120%".
  - "{n} more on Budget".
  - "Not in any line".
  - The empty state and the `null` error state.
  - Hidden: no percent, no "over budget", and every meter hidden.
- **`GoalsWidget`:** the order, "{backed} of {target}", "Target {date}", the status text, the rate-missing caption and the empty state. Hidden: `PROGRESS_HIDDEN` and every meter hidden.
- **`CreditUtilizationWidget`:**
  - The headline share, "of" and the limit, and the rows sorted by share.
  - "over limit" at 112%.
  - The account currency is used per row.
  - The empty state.
  - Hidden: the share, the meter and "over limit" are hidden.
- **`LatestTransactionsWidget`** (updated):
  - 6 items are rendered and the 6th row has the 3-column class.
  - The date is in the caption.
  - The "+N" badge is a button that opens a popover listing every tag.
  - The "lists at most five lines" test becomes "renders six lines, the sixth only from 3 columns".
- **`CashFlowTable`:** the In box's `--in-box` is set from the widest In and is the same while hidden.
- **`NetWorthWidget`:** the month cell keeps one line (no `whitespace-normal`) and gets the narrow list classes.

`test/components.test.tsx`:

- `DashboardView`: eight regions in DOM order (Net worth, Latest transactions, Cash flow, Expenses structure, Recurring, Budget, Goals, Credit utilization). The no-accounts message and no regions stay as before.
- Hidden: no `/[A-Z]{3}\s\d/` anywhere in the view.
- `describe('Money colour')` moves here (step 1).

`test/forms.test.tsx`: the Credit limit field (step 5).

API (`apps/api/test/api.test.ts`, `ledger-do.test.ts`) and ledger (`packages/ledger/test/ledger.test.ts`): as in steps 3 and 4.

`test/amount-output.test.ts`, `test/colour-rules.test.ts` and `test/tokens.test.ts` pass unchanged. They cover the new files on their own.

### e2e (Playwright)

Each test runs in under 10 seconds. Data goes in through `/api` (the `sharedUser` and `client.send` pattern), never through forms, except the one form test in `accounts.spec.ts`.

**`e2e/dashboard.spec.ts`**: extend the seed with:

- a credit card with limit 1,000 and balance −600, plus an overdraft with limit 500 and balance −450;
- a budget line "Food" assigned 30 (so the 40 expense is over) and "Fun" assigned 100;
- an active goal backed 50% with a target date;
- a monthly rule due tomorrow and one 3 days overdue.

Then add these tests:

1. **The four new widgets show their figures.**
   - Recurring: the "overdue" and "due" badges, the "Recurring payments by day, next 30 days" chart, and table rows.
   - Budget: "Food" with "over budget", a "−" Left amount and "133.3%".
   - Goals: "50%" and "Target …".
   - Credit utilization: the total "70%" (1,050 of 1,500), the overdraft row first at "90%", and the card at "60%".
2. **Widget links.** "Open recurring", "Open budget" (with `?month=`), "Open goals" and "Open accounts".
3. **Budget follows the month.** "Previous month" shows "No budget for {month}."; Recurring, Goals and Credit stay the same.
4. **Latest transactions tags.** Tab to the "+N" button and press Enter: a popover lists every tag. Esc returns focus to the button. A tap does the same with `hasTouch`.

**`e2e/local-today.spec.ts`**: add tests under `test.use({ timezoneId })`, one per zone:

- `America/Los_Angeles`: a rule due on the local today shows "due" and not "overdue" on the dashboard, though the UTC day is later.
- `Pacific/Kiritimati` (UTC+14): a rule due on the UTC today is "overdue" only if it is before the local today.
- Both check `watchHydration(page)` has no errors, and the Recurring row count matches `/recurring` at 30 days.

**`e2e/dashboard-layout.spec.ts`**:

- `Id` adds the four new ids, and `toHaveCount(8)`.
- `layoutAt` gets the rows and spans from Decision 10 for 1280, 1920 and 2560.
- 320 and 375 stack eight in DOM order.
- Recurring sits at row 2, column 3 at 2560, and keeps its height (`self-start`) at 12M.
- One test per width, so each stays under 10s.
- The 11- and 12-digit block covers the new widgets: every `[data-slot="money"]` stays inside its box (the existing check), and nothing scrolls sideways at 320, 375, 1280, 1920 and 2560.
- Latest transactions: every title is at least 80px wide (or its full width) beside its tags. Check that titles are wider at 1280 than on staging; the PR records the before and after numbers.
- Net worth: at 320 every month label is one line high (`getClientRects().length === 1`, or height ≤ line height).
- Cash flow at 1280 (two-line statement): the right edges of all In amounts are equal (±1px).

**`e2e/hide-amounts.spec.ts`**:

- The dashboard table count rises from 4 to 7: Net worth, Latest transactions, Cash flow, Expenses structure, Recurring, Budget and Credit accounts. Goals is a list.
- At 375, 1280 and 2560, compare the box of every `[data-widget]`, headline, figure, meter, Recurring badge slot and table cell, hidden against shown.
- At 1280, hidden: `#main` has no `FIGURE`, and there is no "over budget" or "over limit" text. Every `[data-slot="progress"]` has no `aria-valuenow`. Badges and dates stay.

**`e2e/a11y.spec.ts`**: the dashboard row keeps `expectMutedChartTicks` and `expectChartsOutOfTabOrder`, which now cover the Recurring chart. axe runs at 375 and 1280 in both colour schemes, with amounts shown and hidden. No new violations.

**`e2e/accounts.spec.ts`**: add a Credit card with a limit through the form, edit the limit, and see it on the dashboard's Credit utilization.

**`e2e/sidebar-resize.spec.ts`** (if step 17 fixes it): after the keyboard focuses the handle, `elementFromPoint` at the `::after` centre returns the handle, and the `::after` background colour equals the computed `--sidebar-ring`, in light and dark.

**Manual and review-env:** use both seeds at 320, 375, 768, 1280, 1920 and 2560, light and dark, at 6M and 12M. Toggle Hide amounts at each width. Check the Recurring chart with 31 bars, an EUR row without a rate, and a daily rule.

## Data and money

- **No D1 migration.** `credit_limit` and `ref_credit_limit` exist (migration 0000).
- **Writes:**
  - Credit limit changes go through `LedgerDO.setCreditLimit`.
  - Base-currency revaluation, already in `LedgerDO`, also rewrites `ref_credit_limit`.
  - Account creation stays a direct D1 insert, as today, since no other write can touch a row that does not exist yet.
  - No other write is added.
- **Reads added:** `refAmount` on `GET /recurring` (converted at the latest stored rate, `null` without one). The dashboard also calls the existing `/api/budget`, `/api/goals` and `/api/recurring`.
- **Amounts** stay TEXT decimals end to end. New arithmetic goes through big.js in `lib/payment-days.ts`, `lib/budget-progress.ts` and `lib/credit-utilization.ts`, plus the API conversions (`refConverter`, rounded to the base currency's decimals).
- **Percents** are rounded half-up with big.js before they become numbers, and only for `formatPercent`.
- **Currencies:**
  - Recurring sums only base-currency values.
  - Credit rows use each account's own currency, and the credit total uses the `ref*` mirrors.
  - Goals use each goal's currency.
  - Budget is in the base currency.
  - No conversion happens in the browser.

## Risks

- **The ledger step (4) is the riskiest.** `applyRevalue` and its CAS on `version` change.
  - Opus implements it, with the serialization test in `ledger-do.test.ts`.
  - A slip would show as a `ConcurrencyError` on base-currency change, or as a stale `ref_credit_limit`. The settings test catches the second.
- **Fixture churn.** Adding required DTO fields breaks about 20 fixtures in 10 test files. That is expected, and typecheck finds them all.
- **The Cash flow In box on Analytics.** The two-line statement is shared. Step 15 compares Analytics screenshots at 25–41.5rem panel widths, and `hide-amounts.spec.ts` keeps the tooltip test.
- **Hide amounts leaks.** A full red bar or "over budget" would give hidden amounts away. The Goals rule applies to all meters; the unit tests and `hide-amounts.spec.ts` check it.
- **Hydration.** Recurring changes its window and labels after hydration in time zones away from UTC, as the Recurring page does. Badges sit in fixed slots, so nothing moves. Rows can be added or removed at the window's edges, which is accepted, as on Recurring. The `local-today.spec.ts` checks and `watchHydration` catch a mismatch.
- **Tall widgets.**
  - A daily rule gives Recurring 31 rows, and many budget lines are capped at 6. The `--extreme` seed covers both.
  - At 2560, Recurring beside a 12M Cash flow is `self-start`, so it never stretches.
  - If the bottom rows look uneven, the designer can make them `self-start` (Decision 10).
- **Latest transactions at 7.5rem.** 12-digit amounts no longer fit at 12px. This is accepted as outside the bound (open question 2). The extreme layout check uses 11 digits for this widget.
- **The popover adds Tab stops** (at most 6). Rows without hidden tags add none.
- **Seed timing.** If `seed.mts` runs near midnight UTC, `dayOf(0, …)` can still clamp to today. The distinct times fix only the order within a day.
- **The sidebar ring fix** could need `components/ui/sidebar.tsx`. If so, it moves out of scope (step 17) and the PR lists it.
- **Upstream drift.** Overdue counting differs from upstream on purpose: we list every unrecorded occurrence, as Recurring does. The PR says so.

## Acceptance

- [ ] Branched from `origin/staging`. The PR goes into `staging`, and its body asks the user to merge (seed change).
- [ ] `/dashboard` shows eight `WidgetCard` regions in DOM order: Net worth, Latest transactions, Cash flow, Expenses structure, Recurring, Budget, Goals, Credit utilization.
- [ ] The places match the table in Decision 10 at 1, 2, 3 and 4 columns (`dashboard-layout.spec.ts` at 320, 375, 1280, 1920 and 2560, at 6M and 12M). The 2560 free cell holds Recurring.
- [ ] Recurring shows the 31-day chart and the table with the same figures, plus "overdue" and "due" badges from the time-zone-safe helpers. There are no hydration errors in `America/Los_Angeles` or `Pacific/Kiritimati`.
- [ ] Budget follows the month. Overspent lines say "over budget" with a "−" amount and the percent as text.
- [ ] Goals shows active goals with progress, "{saved} of {target}", the status and target dates.
- [ ] Credit utilization shows the total and a table per account. 100% and over reads "over limit".
- [ ] The credit limit can be set when creating and editing an account. `AccountDto` has `creditLimit` and `refCreditLimit`, and `refCreditLimit` follows the base currency.
- [ ] **No D1 migration.** The credit-limit writes go through `LedgerDO`.
- [ ] Every chart has a table, no chart is a Tab stop (`a11y.spec.ts`), and every progress bar prints its figure.
- [ ] Hide amounts moves no widget, figure, meter, badge slot or table cell at 375, 1280 or 2560 (`hide-amounts.spec.ts`). Meters and over words are hidden, and dates and badges stay.
- [ ] Light and dark: axe shows no new violations at 375 and 1280, and the chart ticks are muted in both modes.
- [ ] Extreme data (11–12 digit amounts, long names, a daily rule): nothing overflows its box and nothing scrolls sideways from 320 to 2560, in light and dark.
- [ ] Empty states: no accounts (one message), no rules, nothing due, no budget lines, no active goals, no credit limits, and a budget that failed to load.
- [ ] Every PR #111 nit is done:
  - the comment;
  - the `dashboard-grid.md` lines;
  - Latest transactions: wider titles, keyboard and touch tag names, 6 items from 3 columns;
  - the In alignment;
  - Net worth at 320;
  - one page load per layout check;
  - the `Money` colour test moved;
  - the seed order.
  - The sidebar ring is either fixed or listed out of scope in the PR.
- [ ] Analytics is unchanged except the accepted two-line Cash flow table and its In alignment (screenshots).
- [ ] Only `components/ui` components are used, no file in it changed, and `package.json` has no new dependency.
- [ ] No palette, hex or `dark:` colour classes. `formatMoney` is used only in `money.tsx`. All money arithmetic uses big.js.
- [ ] Every new or changed e2e test runs in under 10 seconds.
- [ ] DESIGN.md (Grids, Tables, Money, Chart, Inputs) and PARITY.md (rows 107 and 230, section 9) are updated.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test && pnpm -F @mt/web e2e` pass.

## Open questions for the user

1. Should the Credit limit field in the account form (Decision 8) stay in this PR, or ship as its own PR first (roadmap Phase 4 P0, "credit limit and account summaries")? Without the field, users cannot fill the widget except through the API.
2. Latest transactions amount: a 7.5rem box (as on Transactions, bound 11 digits) or 8.5rem (keeps today's 12-digit guarantee, 1rem less room for titles)? The plan assumes 7.5rem.
3. While Hide amounts is on, the plan hides progress bars and percentages on Budget, Goals and Credit utilization (the Goals rule), so an over-budget or over-limit state does not show. Is that right, or should the percentages stay visible as on Cash flow's "Saved"?
