# Dashboard: Recurring, Budget, Goals and Credit utilization widgets

| Branch                         | Cut from         | PR into   | Roadmap                                                              |
| ------------------------------ | ---------------- | --------- | -------------------------------------------------------------------- |
| `feat/dashboard-cheap-widgets` | `origin/staging` | `staging` | Phase 1.3 (`docs/plans/moneymatter-gap-roadmap.md`, owner's roadmap) |

## Goal

The dashboard gets four more widgets. Each one is built from data the API already has, plus two small API fields:

- **Recurring (next 30 days):** what goes out and comes in from today to 30 days ahead. A bar chart shows the money per day, and a table lists each payment. A payment that is overdue or due within three days gets a badge.
- **Budget:** this month's budget lines. Each line shows a progress bar of spent against budgeted. An overspent line says so in words and with a minus sign, not only in colour.
- **Goals:** each active goal's progress toward its target, and its target date.
- **Credit utilization:** how much of the credit limits is in use, as one bar for all accounts, then a table with a row per account that has a limit. The "Credit limit" field and the API behind it ship first, in their own PR (`feat/account-credit-limit`, see "Lead decisions"); this branch only reads `creditLimit` and `refCreditLimit` from `AccountDto`.

The branch also clears the follow-up nits from PR #111. The free cell at 2560px gets the Recurring widget, and all eight widgets get a place at 1, 2, 3 and 4 columns.

**Shape round done (step 7).** The section "UI" below is the settled design: layouts, states, components and copy for each widget. Where it and an older line of this plan disagree, "UI" wins.

## Lead decisions (shape round)

The lead answered the three open questions before the shape round:

1. **The credit-limit API and the form field ship first, in a separate PR** (`feat/account-credit-limit`). That PR owns old Decision 2, Decision 8, the `account-form.tsx` / `account-panels.tsx` / API / `LedgerDO` changes, their tests, the DESIGN.md Inputs line and PARITY row 107. This branch starts after it is merged into `staging` (rebase onto it), and only consumes `AccountDto.creditLimit` and `refCreditLimit`.
2. **Latest transactions amount column: 7.5rem**, as on Transactions (bound 11 digits), with the date moved into the caption.
3. **Hide amounts hides the progress bars and percentages** on Budget, Goals and Credit utilization, as on the Goals page, and nothing moves.

Out of scope (Phase 2 or later): Balance trend, Categories watchlist, FIRE, Customize, multi-month periods, budget pace ("ahead of plan"), upstream's "% of income" summary for subscriptions, and reached-goal toggles. Each of these needs a new API or user preferences.

## Constraints

Every brief for this branch repeats these rules:

- **Upstream is a behaviour spec, not code.** The files below are read-only references. No code is copied from them:
  - `legacy/moneymatter/packages/frontend/src/components/widgets/{upcoming-payments-strip.ts,subscriptions-overview.vue,budget-widget.vue,goals-widget/index.vue,credit-utilization-widget.vue}`
  - `common/utils/account-balance.ts` (`computeCreditUsed`)
  - The new lib files say in a one-line comment which upstream widget their rules follow. `NOTICE.md` already covers ported rules ("Modifications"), so it does not change.
- **shadcn only.** Every component this plan needs is already in `apps/web/src/components/ui`: `card`, `chart`, `table`, `badge`, `progress`, `popover`, `tooltip`, `button`. No `pnpm dlx shadcn@latest add` is needed. No file in `components/ui/` changes. A new colour on `Progress` comes from a class on its root (`*:data-[slot=progress-indicator]:bg-…`), never from editing `progress.tsx`.
- **Charts** use only shadcn `Chart` (Recharts) and follow the Chart Text Rule: every chart has a table next to it with the same figures. Set `accessibilityLayer={false}`, give the container `role="img"` and an `aria-label`, and put a `formatter` on every tooltip (`test/amount-output.test.ts`).
- **Colour:** Kumo semantic tokens only. No palette classes, no hex values and no `dark:` colour classes (`test/colour-rules.test.ts`). The meaning of each colour:
  - `chart-income`: income, or low utilization.
  - `chart-expense`: over budget, over 70% utilization, or overdue.
  - `chart-warning`: due soon, or 40–70% utilization.
  - `chart-1`: an ordinary payment on the Recurring strip (its bars must reach 3:1, see DESIGN.md's Chart Text Rule).
  - Goals keep the default brand `Progress`, as on the Goals page.
- **Money:**
  - Amounts are decimal strings, and all arithmetic on them goes through big.js. Amounts are shown only through `Money`.
  - A percent becomes a JS number only after big.js has rounded it, and only for `formatPercent` or `formatChangePercent`.
  - Chart plot values may be `Number(…)`, but only for drawing.
- **Hide amounts** moves nothing at any width:
  - Amounts sit in boxes whose width never depends on the amount (`table-fixed` columns, `AMOUNT_BOX`, or the width of a line).
  - Progress follows the Goals rule. While amounts are hidden, every bar is an empty `fill` track with no value and `aria-valuetext="progress hidden"`, and its percent box stays empty.
  - Status words that give the amount away ("overspent", "over limit") go too, as Budget's "overspent" does. The status line keeps its height.
  - A percent headline (Credit utilization) shows "••••" in `text-subtle`, read as "share hidden", like a masked amount.
  - Dates, counts and the "overdue" and "due soon" badges stay. Charts stay, as on Cash flow; their tooltips mask amounts through `Money`.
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
   - No web code reads the limit. PARITY.md row 107: "credit limit only in the API (on create), missing from `AccountDto` and the UI".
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

These are made in this plan. The designer can change the shapes in the shape round, but not the data rules. Decisions 1, 2 and 8 now belong to `feat/account-credit-limit` (Lead decision 1); they stay here as the record of what that PR does.

1. **No D1 migration.** The credit limit columns exist (Fact 6).
2. **Credit limit API (an opus step, through `LedgerDO`). Moved to `feat/account-credit-limit`.**
   - `AccountDto` gains `creditLimit: string` and `refCreditLimit: string`.
   - `POST /api/accounts` converts the limit to the base currency at today's rate (`computeRefAmount`). A request may also send `refCreditLimit`, as it may send `refInitialBalance`.
   - `PATCH /api/accounts/:id` accepts `creditLimit`. It calls a new `LedgerDO.setCreditLimit({ accountId, creditLimit })`, which writes both columns inside the DO's serial queue.
   - `revalueUser` and `applyRevalue` also recompute `ref_credit_limit` at today's rate when the base currency changes. With no rate, the old value is kept and the account counts in `skipped`.
   - Why the DO: the `ref*` mirrors "move together with their native fields". A limit change that runs while a revaluation is going on must not be overwritten by a mirror computed from the old limit.
3. **Recurring base amount (a small API step).**
   - `RecurringPaymentDto` gains `refAmount: string | null`: the amount in the base currency at the latest stored rate on or before today (`refConverter(db, userId).convert({ …, time: new Date() })`).
   - It is `null` when no rate is stored. Without a base currency it equals `amount`.
   - Every route that returns the DTO fills it in, so `toDto` becomes async or takes a converter.
   - The chart and the headline sum `refAmount`. An occurrence with a `null` value is listed in its own currency, its account caption ends in "· no exchange rate", and a note under the table says it is not in the total or the chart: upstream's skip, made visible.
4. **Recurring window.** It runs from today through today + 30, the same as the 30-day choice on the Recurring page, so the two agree. The chart has 31 day slots, today first. It draws what goes out (the headline's figure); income is listed in the table, not drawn (UI → Recurring).
   - **Overdue:** every unrecorded overdue occurrence is listed with its own date and an "overdue" badge, as Recurring lists them. The chart puts its amount on today's bar, as upstream does.
   - **Due soon:** not overdue, and dated within 3 days of the user's today. Before hydration, "due soon" is not shown at all. Its badge sits in a fixed slot, so its arrival after hydration moves nothing. (The shape round renamed the badge from "due" to "due soon": every row in the list is due at some point.)
   - **Overdue beats due soon** on a shared day.
5. **Budget line figures**, in big.js, in `lib/budget-progress.ts`:
   - budget = assigned + carriedIn.
   - share = spent ÷ budget × 100, rounded half-up to 1 decimal, and `null` when budget ≤ 0.
   - A line is over when `remaining < 0`. Its bar is full, its share stays as text (for example "120%"), and "overspent" (the Budget page's word) is spelled out with the Left amount (UI → Budget).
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
8. **Credit limit field. Moved to `feat/account-credit-limit`.** "Credit limit" goes into the account form and the Edit account panel.
   - It is shown for the Credit card and Overdraft types. Another type keeps a non-zero limit, read-only, with a note.
   - It is optional, defaults to 0, and takes the same decimal input as "Opening balance".
   - The designer settles the shape in that PR's own shape round. This is the smallest UI that lets a user fill the widget.
9. **What the widgets follow.** Budget follows the dashboard's month (`MonthNav`). Recurring, Goals and Credit utilization show now, whatever the month, and their captions say so, as "Most recent, all months" does on Latest transactions.
10. **Places (all eight).** Placement keeps DOM order equal to reading order. The new widgets come after Expenses structure in the order Recurring, Budget, Goals, Credit utilization. NW is Net worth, LT Latest transactions, CF Cash flow, ES Expenses structure, RC Recurring, BU Budget, GO Goals and CU Credit utilization.

    | Columns | Rows (shape round)                            |
    | ------- | --------------------------------------------- |
    | 1       | NW / LT / CF / ES / RC / BU / GO / CU         |
    | 2       | NW NW / LT CF / ES CF / RC BU / GO GO / CU CU |
    | 3       | NW LT CF / ES ES CF / RC BU BU / GO GO CU     |
    | 4       | NW NW LT CF / ES ES RC CF / BU BU GO CU       |
    - **Changed in the shape round:** at 2 columns Goals and Credit utilization each span both columns (the plan had `GO CU`). Goals with 6 items is about 600px tall at 25rem and Credit with 1–3 accounts about 300px, so a shared row would stretch Credit into a tall, mostly empty panel. Across both columns Goals gets its 2-column list and Credit its 4-column table.
    - At 4 columns RC fills the free cell beside Cash flow and is `self-start` there, like ES, so a 12-month Cash flow does not stretch it.
    - **A row in the middle of the grid stretches** (`RC BU` at 2 columns, `RC BU BU` at 3): both cards hold capped lists of about the same height (UI → heights), so they end together.
    - **The grid's last row keeps its own height** (`self-start`): `GO GO CU` at 3 columns, `BU BU GO CU` at 4. Nothing sits below it, so a shorter card leaves no hole, only a ragged bottom edge, and never a tall empty panel. At 2 columns the last rows hold one card each, so the class does nothing there.

11. **Latest transactions.**
    - The amount column becomes the Transactions "Two lines" shape:
      - a `[--amount-box:7.5rem]` box in an 8.5rem column (`w-34`);
      - `Money` with `fit="var(--amount-box)" wrap`, spanning both lines of the row;
      - the date moves into the caption ("{category or account} · {date}", the date in `<time>`).
    - That frees 2.5rem for titles at every width (measured on staging at 1280: titles are 94px beside the 11rem column; they become about 160px).
    - The design bound for this widget becomes 11 digits, the bound for a single transaction on Transactions (Lead decision 2). Today it is 12 digits at the floor, and that guarantee is dropped here.
    - **Changed in the shape round:** each row's whole tag group becomes one `Popover` trigger (a `button` around the badges), not only the "+N" and count badges. A row with one long tag shows no "+N", so its truncated name would otherwise be reachable by hover alone. The popover lists every tag of the row in full. One Tab stop per row with tags (at most 6). UI → Latest transactions.
    - From 3 columns (`@6xl/dashboard`) the widget shows 6 lines, and 5 below that. The 6th line is rendered always and hidden below 3 columns, in both row layouts. The loader keeps `6 * 2` transactions.
12. **Cash flow two-line statement.** In's box takes the width of the widest In amount of the table's months, capped at 10rem.
    - In's amount is right-aligned in it, so the In figures form a column from month to month. The box still starts 8px after "In".
    - The width comes from a pure helper next to `Money` (`moneyWidthEm(amount, currency, opts)` in `money.tsx`, from the same `budgetEm`). It is computed from the real amounts whether they are shown or hidden, so Hide amounts never changes the box.
    - While hidden, "••••" sits at the box's left edge, so its position gives no hint of the amount's length. Out's and Net's boxes are anchored at the row's right edge and do not depend on In's box.
13. **Net worth at 320px.** Below a 21rem table, the month-end table becomes the two-line list Expenses structure uses: the month on the first line and the amount under it, in a box as wide as the row. Month names never wrap, and the amount keeps its 12-digit box.
    - Confirmed in the shape round. The widest label, "September 2026", is 114px at the row header's 600 14px; the table needs 114 + 16 + 176 = 306px for it. That fits at 375 (311px) with 5px to spare, too little to rely on, so 21rem (336px), the Expenses structure threshold, stays: both widgets are lists on a phone, and both are tables from a 336px panel.

## UI

The settled design from the shape round (step 7). Class names are the intent; the implementer may reorder them. Tokens only: no hex, no palette classes, no `dark:` colour classes. Every component named here is already in `components/ui/` (`card`, `chart`, `table`, `badge`, `progress`, `popover`, `tooltip`, `button`); nothing is added and no file there changes. DESIGN.md carries the same rules in its own sections (Grids, Tables, Cards, Chart, Badges, Hide amounts).

Measured on staging (60e41d8) for this round: a column's panel is 256px at 320, 311px at 375, 404px (25.25rem) at 1280, 467px (29.2rem) at 1920 and 498px (31rem) at 2560; two columns span 856, 981 and 1044px. Nothing scrolls sideways at any width. The JSON and screenshots are in the designer's worktree under `.design-review/feat-dashboard-cheap-widgets/shape/`.

Compared with the MoneyMatter demo dashboard (layout only): its cards have one fixed height and scroll inside, so a Credit utilization card with one account is mostly empty. Here cards keep their own height and the lists are capped instead, with a "{n} more" link to the page that has them all. Its Recurring strip is the model for ours: outflow only, three labelled ticks, due days coloured.

### Shared parts

- **Headline** (Budget, Recurring, Credit): the Cash flow pattern. A caption line (`text-sm text-muted-foreground`, as on Cash flow and Net worth), the figure (`text-3xl font-semibold tabular-nums`, `Money fit="100cqi" fitMin="14px"`) on a fixed line, then one more line of its own height. The card body is `@container`, so `100cqi` is the panel's width.
- **Empty state** (every widget, Latest transactions and Expenses structure included, so all eight agree): one sentence in `text-sm text-muted-foreground`, then an optional inline link (`text-link underline underline-offset-4`), centred in the panel: `flex min-h-32 flex-col items-center justify-center gap-1 text-center`. No icon and no button: the card's action link is already there.
- **"{n} more on {Page}"** footer: an inline link under the list, `text-sm`, `pointer-coarse:min-h-11 pointer-coarse:inline-flex pointer-coarse:items-center`, to the page with the same month where it has one. It is not shown when nothing is left out.
- **Row captions** (the second line of a row: an account, a date, a status) are `text-caption text-muted-foreground`, as on Latest transactions.
- **Status words** are text first; colour only repeats them (Sign Before Colour Rule). "overspent" (Budget, the Budget page's word), "over limit" (Credit), "overdue" and "due soon" (Recurring badges). Every share is printed next to its bar.

### Meter (`components/dashboard/meter.tsx`)

`Meter({ label, share, tone = 'brand', percent = true, valueText })` wraps the shadcn `Progress`. **Changed in the shape round:** it reads `useAmountsHidden()` itself instead of taking a `hidden` prop, as `Money` does, so no caller can forget it.

- **Layout:** `grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-2` with the bar in column 1 and the percent box (`h-5 text-right text-sm text-muted-foreground tabular-nums`) in column 2, the Goals page's box. With `percent={false}` it is the bar alone (the Credit headline, whose share is the figure above it).
- **Tone** (a class on the `Progress` root): `bg-fill` track always. `income`, `warning` and `expense` add `*:data-[slot=progress-indicator]:bg-chart-income` (`-warning`, `-expense`); `brand` keeps the shadcn indicator (`bg-primary`). The bar is `h-2`, as the shadcn default.
- **Value:** `Math.min(share, 100)`. Over 100 the bar is full and the percent box carries the figure ("112%").
- **No share** (`share === null`, budget 0 with spending): an empty bar, "—" in the percent box, and `aria-valuetext` from `valueText` (Budget passes "no budget set").
- **Hidden:** `value={null}`, no tone class (the track is `bg-fill` and the indicator is not drawn), `aria-valuetext="progress hidden"`, the percent box rendered but empty. Its size does not change, so nothing moves.
- **Name:** `aria-label={label}` ("Food: share of budget spent"); `aria-valuetext={formatPercent(share)}` when shown.

### Progress rows (Budget lines, Credit accounts)

One table shape, a list below 44rem. `table-fixed`, `@container` on the wrapper.

- **Table, from a 44rem table** (at 2 columns spanning both, at 3 columns Budget spans 2):
  - Row header (free width): line 1 the name (`truncate font-medium`, `title`), with `AccountAvatar` before it on Credit; line 2 the `Meter` with its percent.
  - Three `AMOUNT_COLUMN` columns, right-aligned, `align-top`: Budget is Spent | Budget | Left; Credit is Used | Limit | Available.
  - The last cell's line 2 holds the status word, right-aligned, `text-caption text-danger`: "overspent" on Budget, "over limit" on Credit. It is not rendered while hidden; the line keeps its height through the meter in the row header.
- **List, below 44rem** (every single column, and Credit at 3 and 4 columns): the row becomes `grid` with three lines.
  - Line 1: the name (and avatar), then a 4rem status slot over the percent box, on every row: the status word (`text-caption text-danger`) when the row is over, else empty, so the word is never cut and nothing moves when amounts hide.
  - Line 2: the `Meter` and its percent.
  - Line 3: the label ("Left" / "Available", `text-caption text-muted-foreground`), then the amount in a 10rem box on the right (`AMOUNT_BOX`).
  - Spent, Budget, Used and Limit are not in the list. The table's sr-only header still names them, and the full figures are one link away.
- Budget tone: `expense` when over, `warning` from 80%, else `income`. Credit tone: its band (Decision 7).

### Recurring (`recurring-widget.tsx`)

- **Headline:** the caption "Going out in the next 30 days"; the figure `Money flow="out"` of Σ day `out` in the base currency; then "{n} payments · {m} overdue" in `text-sm text-muted-foreground` (n is every occurrence in the table, in or out; the overdue part is left out when m is 0). Counts are not amounts, so they stay while hidden.
- **Chart** (shadcn `ChartContainer` + `BarChart`, `className="h-24 w-full"`): 31 day slots, today first.
  - **Changed in the shape round: outflow only.** One series, `out`. Income is in the table and not drawn: the figure above the chart is what goes out, and two series in 31 thin slots would read as noise.
  - `Cell` fill per day: overdue → `var(--chart-expense)`, due soon → `var(--chart-warning)`, else `var(--chart-1)`. The table's badges say the same in words.
  - `barCategoryGap="20%"`, `radius={2}`, `minPointSize` 2 on non-zero days only. A `ReferenceLine y={0}` in `var(--border)` is the baseline, so a month with one payment still reads as a strip. No Y axis and no grid.
  - X axis: exactly three ticks, days 0, 15 and 30 (`ticks={[d0, d15, d30]}`), reading "Today", then `formatDayMonth` ("19 Dec", "3 Jan"). The first is anchored `start`, the last `end`, so neither is clipped at 256px. Ticks are muted (`expectMutedChartTicks`).
  - Tooltip: the day (`formatDate`) and `Money flow="out"`; masked while hidden, as on Cash flow.
  - `accessibilityLayer={false}`, `role="img"`, `aria-label="Going out by day, next 30 days"`.
- **Table** "Recurring payments in the next 30 days", `table-fixed`, in the order of `upcomingOccurrences` (overdue first, then by date). **Changed in the shape round: capped at 5 rows.** A daily rule would otherwise give 31 rows and a 1,500px card.
  - From a 28rem table: Date (`w-26`; `<time>` on line 1, the badge slot on line 2) | Name (free; the rule's name `truncate` with `title`, the account in `text-caption text-muted-foreground` under it) | Amount (`AMOUNT_COLUMN`, right; `Money flow` of `refAmount` in the base currency).
  - Below 28rem (every phone): line 1 the date, then the amount in a 10rem box on the right; line 2 the name, full width; line 3 the account, then the badge slot (`w-16`, right). The existing "Date and amount, then name" shape, with the badge slot added.
  - **Badges:** `Badge variant="danger"` "overdue", `variant="warning"` "due soon", in a slot that is always rendered (`h-5`), so a badge that arrives after hydration moves nothing.
  - **No exchange rate** (`refAmount === null`): `Money` of `amount` in the account's currency, and the account caption ends in " · no exchange rate".
  - **The rest row** (a `tfoot` row when more than 5 occurrences are in the window): the link "{k} more on Recurring" with "through {formatDate(through)}" under it, and in the amount column Σ of the rest going out (`Money flow="out"`), with Σ of the rest coming in under it (`Money flow="in"`, `text-sm`) when not 0. With the headline, the table then carries every figure the chart draws; this is the documented exception to the Chart Text Rule (DESIGN.md).
  - **Note** under the table when any occurrence has no rate: "{k} payments in other currencies are not in the total or the chart: no exchange rate is stored yet." (`text-sm text-muted-foreground`).
- **Empty:** no rules: "No recurring payments yet." with "Add one on Recurring"; rules but nothing in the window: "Nothing is due in the next 30 days." No headline, chart or table in either.

### Budget (`budget-widget.tsx`)

- **Headline:** the caption "Left in {monthLabel}", or "Overspent in {monthLabel}" when shown and `totals.remaining < 0` (always "Left in …" while hidden). The figure is `Money` of `totals.remaining` as a level (red, "−"). Then the total's `Meter` with its percent (label "Budget: share spent", tone by the line rule).
- **Lines:** the progress rows above, from `dashboardLines` (at most 6).
- **Footer:** "{n} more on Budget" (to `/budget?month=`), then "Not in any line: {Money}" in `text-sm text-muted-foreground` when `unbudgeted ≠ 0`.
- **Empty:** "No budget for {monthLabel}." with "Set up a budget" (`/budget?month=`). **Error** (`budget === null`): "The budget could not be loaded." The other widgets still render.

### Goals (`goals-widget.tsx`)

- The caption "Active goals" above a `ul` (named by it) that has 2 columns from a 36rem panel (`grid gap-x-6 gap-y-5 @xl:grid-cols-2`), so at 2 columns (spanning both) and at 3 columns (spanning 2) it is two columns of goals.
- Each `li` is `@container`, four lines:
  - Line 1: the name, `truncate font-medium` with `title`.
  - Line 2: the `Meter`, tone `brand`, share `goal.percent`, label "{name}: progress".
  - Line 3: "{backed} of {target}" on one line from a 22rem item; below that the backed amount on one line and "of {target}" on the next. Each `Money` in the goal's currency, `fit` to its line less the words.
  - Line 4: the status from `PROGRESS_TEXT` on the left (`text-caption text-muted-foreground`; `PROGRESS_HIDDEN` while hidden, except "No accounts linked"), and "Target {formatDate}" in `<time>` on the right when the goal has a date.
  - When a linked account has `rateMissing`: a fifth line, "An account has no exchange rate yet and counts as zero."
- **Footer:** "{n} more on Goals". **Empty:** "No active goals." with "Set a goal".

### Credit utilization (`credit-utilization-widget.tsx`)

- **Headline:** the caption "In use now". The figure is the total share as text (`text-3xl font-semibold tabular-nums`, `formatPercent`). When more is in use than the limits (big.js on the amounts, not the rounded share), "over limit" follows it in `text-sm text-danger`; exactly at the limit it reads 100% with no word. With no total: "—" and an sr-only "no total". While hidden: "••••" in `text-subtle`, read as "share hidden", the width of the figure line unchanged (the line is fixed height and the figure left-aligned).
- Then a `Meter` with `percent={false}` and the band's tone.
- Then a `dl` of Used, Limit and Available in the base currency (the Cash flow figure pattern): one row each below 34rem, three columns from 34rem. Available = limit − used, below 0 as a level ("−").
- **Rows:** the progress rows above, in each account's own currency, sorted by share (Decision 7). There is no cap: credit accounts are few.
- **Empty:** "No accounts with a credit limit." with "Set a limit on Accounts" (`/accounts`).

### Latest transactions (`latest-transactions-widget.tsx`)

- **Amount:** an 8.5rem column (`w-34`, `[--amount-box:7.5rem]`), `Money fit="var(--amount-box)" wrap`, `align-top`, spanning both lines of the row (Lead decision 2).
- **Caption:** "{category or account} · {date}". The label part is `min-w-0 truncate`, the `<time>` is `shrink-0`, so the date is never cut.
- **Narrow third line stays** below a 24rem table: two columns at 375 would leave a title of about 85px. The third line holds only the amount, full width.
- **Tags: the whole tag group is one Popover trigger** (`PopoverTrigger asChild` on a `button type="button"`, `group/tags relative inline-flex min-w-0 rounded-full`, the 3px focus ring of `Badge`):
  - `after:absolute after:-inset-y-1` gives a 24px target with a mouse; `pointer-coarse:after:-inset-y-3` gives 44px on touch.
  - Its badges get `group-hover/tags:bg-accent`, so the group reads as one control.
  - Its name is its visible text (WCAG 2.5.3): "household, work, +2 more tags", or "3 tags" for the narrow count badge, or the tag's name alone for a single tag.
  - `PopoverContent align="start" className="w-auto max-w-[min(20rem,calc(100vw-2rem))] p-3"`, `aria-label="Tags of {title}"`. A `PopoverTitle` "Tags", then a `ul` of outline badges, each `whitespace-normal wrap-anywhere`, so a long tag is shown whole.
  - Esc and outside click close it; focus returns to the trigger (Radix). At most one Tab stop per row.
- **6 lines from 3 columns:** the 6th row gets `hidden @6xl/dashboard:table-row`, and in the narrow layout `@6xl/dashboard:grid` (whatever display the narrow row uses).
- Measured effect at 1280: titles go from 94px to about 160px.

### Cash flow In box and Net worth at 320

- Decision 12 and Decision 13 stand as written. Staging at 1280 measures the In right edges at 926, 988, 934 and 897px, a 91px spread; after the change they agree within 1px.

### Heights at 1280 (two columns, 404px panels)

Estimates for the seeded data, so the stretched middle rows do not open a hole: Recurring (headline 96 + chart 96 + 5 rows and the rest row about 290) ≈ 560px; Budget (headline 110 + 6 list rows of 3 lines about 380 + footer 40) ≈ 600px. They end within one row of each other; the shorter panel's extra space falls below its last row, not inside a figure. Goals and Credit span both columns, so their heights are their own.

## Changes

All paths are under `apps/web/src/` unless noted. Where a widget entry below and the section "UI" disagree, "UI" wins. **UI** marks work for the designer (shape before the implementer, polish after). **API/DB** marks work for the implementer alone. **Opus** marks the step that goes through `LedgerDO`.

### `packages/shared/src/index.ts` (API/DB)

- `AccountDto` gains `creditLimit: string` and `refCreditLimit: string` in `feat/account-credit-limit` (with its 18 fixtures). This branch reads them.
- `RecurringPaymentDto`: add `refAmount: string | null`, with a doc comment naming the rule from Decision 3.
- **Consumers:** `RecurringPaymentDto` fixtures are in `forms.test.tsx`, `lib.test.ts` and `apps/api/test/api.test.ts`. Add the field there; do not make it optional.

### `apps/api/src/routes/recurring.ts` (API/DB)

- Every response fills `refAmount` (Decision 3). Build one `refConverter` per request, not one per rule.

### `apps/api/src/routes/accounts.ts`, `apps/api/src/ledger-do.ts`, `apps/api/src/lib/revalue.ts`, `packages/ledger/src/revalue.ts` (API/DB, **opus**). Moved to `feat/account-credit-limit`.

This branch makes none of these changes. They are kept as the record of what that PR does. `AccountDto.creditLimit` and `refCreditLimit` arrive with it.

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

### `components/account-form.tsx`, `components/account-panels.tsx` (UI). Moved to `feat/account-credit-limit`.

- That PR adds the "Credit limit" field (Decision 8). The panel sends `creditLimit` only when it changed. The 422 for a missing rate shows through the existing `FormError`, with the same text as the opening-balance case.

### New: `lib/payment-days.ts`

Pure, using big.js, no React.

- `paymentDays(occurrences: Occurrence[], from: string, through: string, today: string | null): PaymentDay[]` returns one entry per day from `from` to `through`.
  - Each entry is `{ date, out: string, in: string, state: 'overdue' | 'due-soon' | null, unconverted: number }`.
  - An overdue occurrence counts on `from`.
  - `due-soon` is set only when `today !== null` and the date is ≤ `addDays(today, 3)`.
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
- Each `CreditRow` carries `available` = limit − used (big.js; below 0 when over the limit), for the Available column (UI → Progress rows).
- `creditTotal(rows): { used: string; limit: string; available: string; share: number | null }`, in the base currency from the `ref*` fields.

### `lib/format.ts`

- Add `formatDayMonth(value: string): string` ("19 Dec"), `DISPLAY_LOCALE`, `day: 'numeric', month: 'short'`, for the Recurring chart's ticks. Unit test next to `formatDate`.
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

- As in UI → Meter. It reads `useAmountsHidden()` itself. Budget, Goals and Credit utilization use it.

### `components/dashboard/widget-card.tsx` (UI)

- `WidgetLink.to` adds `'/recurring' | '/budget' | '/goals'`. `search` stays `{ month }`, which Budget uses.
- **Consumers:** all eight widgets.

### New: `components/dashboard/widget-empty.tsx` (UI)

- `WidgetEmpty({ children, link? })`: the empty state from UI → Shared parts. Used by the four new widgets, and by Latest transactions and Expenses structure in place of their current empty paragraphs (same words, now centred). See open question 9.

### New: `components/dashboard/recurring-widget.tsx` (UI)

- Title "Recurring". Action: `WidgetLink` to `/recurring`, "Open recurring".
- **Props:** `rules`, `accounts`, `loadedOn`. Inside: `today = useLocalToday()`, `from = today ?? loadedOn`, `through = addDays(from, 30)`, `before = overdueBefore(today, loadedOn)`, and `occurrences = upcomingOccurrences(rules, before, through)`.
- Headline, chart (outflow only, three ticks), table (cap 5 and the rest row), badges, note and empty states: UI → Recurring.

### New: `components/dashboard/budget-widget.tsx` (UI)

- Title "Budget". Action: `WidgetLink` to `/budget` with `{ month }`, "Open budget".
- **Props:** `budget: BudgetDto | null`, `month`.
- Headline, progress rows, footer, empty and error states: UI → Budget and UI → Progress rows.

### New: `components/dashboard/goals-widget.tsx` (UI)

- Title "Goals". Action: `WidgetLink` to `/goals`, "Open goals".
- **Props:** `goals`.
- List, items, footer and empty state: UI → Goals.

### New: `components/dashboard/credit-utilization-widget.tsx` (UI)

- Title "Credit utilization". Action: `WidgetLink` to `/accounts`, "Open accounts".
- **Props:** `accounts`, `currency` (base).
- Headline, `dl`, progress rows and empty state: UI → Credit utilization and UI → Progress rows.

### `components/dashboard/latest-transactions-widget.tsx` (UI)

- `LATEST_COUNT` is now 6, and `LATEST_NARROW_COUNT = 5`. The 6th row is hidden below 3 columns in both row layouts (UI → Latest transactions). The implementer checks both layouts in the browser.
- The amount column, the date in the caption and the tag-group popover follow Decision 11 and UI → Latest transactions. `MoreTags` and the narrow count badge are folded into one `TagGroup` trigger per row.
- `NARROW_ROW` and `NARROW_TEXT` stay for the third-line layout below 24rem; the third line holds only the amount.
- **Consumer:** `routes/_app/dashboard.tsx` reads `LATEST_COUNT` for the loader slice.

### `components/dashboard/net-worth-widget.tsx` (UI)

- Below a 21rem table, the month-end table takes the Expenses structure list layout (Decision 13): `@container` on the table wrapper, then `@max-[21rem]:block`, a sr-only header, and the row as `grid` with the month in row 1 and the amount in row 2 at full width.

### `components/dashboard/expenses-structure-widget.tsx`

- Line 21, comment: "On the Dashboard the card spans two columns from 3 columns on and keeps its own height (`self-start`)."
- Its empty paragraph becomes `WidgetEmpty` (same words), as in Latest transactions.

### `components/dashboard/dashboard-grid.tsx` (UI)

- `DashboardWidgetId` adds `'recurring' | 'budget' | 'goals' | 'credit-utilization'`.
- `DASHBOARD_LAYOUT` in DOM order, with literal classes (Decision 10). Suggested place strings; the implementer verifies them with the layout spec:
  - recurring: `@min-[120rem]/dashboard:col-start-3 @min-[120rem]/dashboard:row-start-2 @min-[120rem]/dashboard:self-start`
  - budget: `@6xl/dashboard:col-span-2 @min-[120rem]/dashboard:self-start`
  - goals: `self-start @3xl/dashboard:col-span-2 @min-[120rem]/dashboard:col-span-1`
  - credit-utilization: `self-start @3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1`
  - The four existing entries are unchanged. Auto-placement fills the rest in DOM order. The designer traced it by hand at 2, 3 and 4 columns and it gives the table in Decision 10; the layout spec confirms it.
  - Goals and Credit are always in the last row (or alone in their row at 1 and 2 columns), so `self-start` on them is safe at every width. Budget is `self-start` only at 4 columns, where it is in the last row; at 2 and 3 columns it stretches with Recurring.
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
- **Seed requirements from the shape round.** Every field a widget shows is in the seed, with its extreme. The base seed must show each state at a glance; `--extreme` adds the longest values.
  - **Recurring:**
    - Record the past occurrences of most rules (the seed's rules start in July to November, so about 25 overdue occurrences show today). Leave 1–2 rules with one unrecorded past occurrence, so "overdue" shows without filling the table.
    - One rule due within 3 days (a "due soon" badge), one income rule in the window (the rest row's "in"), and one EUR rule on Holiday savings with no EUR→PLN rate stored for today, so its `refAmount` is `null` (the "no exchange rate" caption and the note). If the seed's stored EUR rate makes it convertible, use a currency with no rate (for example a USD account with the USD rate left out of the latest day), and say which in `SKILL.md`.
    - More than 5 occurrences in the window, so the rest row shows.
    - `--extreme`: a daily rule (31 occurrences), and a rule with a 12-digit amount on an account with a long, unbroken name.
  - **Budget** (the current month and the two before it):
    - 8 or more lines, so "{n} more on Budget" shows (2 more).
    - One line over (Transport, kept), one at 80–99% (the warning tone), one with assigned 0 and some spending (share "—", "overspent"), and one well under.
    - Spending outside every line, so "Not in any line" is not 0.
    - `--extreme`: a line with 11-digit assigned and spent and a long, unbroken name.
  - **Goals:**
    - 7 or more active goals, so "{n} more on Goals" shows; one paused goal (left out).
    - One past its target date (overdue), one reached, one with no linked accounts, one with no target date, and one linked to the EUR Holiday account with no rate (`rateMissing`).
    - `--extreme`: a 12-digit target and a long, unbroken name.
  - **Credit utilization**, one account per band and state:
    - a card at about 15% (low);
    - an EUR card at about 55% (medium), so its row is in EUR and `refCreditLimit` differs from `creditLimit`;
    - a card at about 92% (high);
    - the Overdraft with limit 3,000 and balance −3,360 (112%, "over limit");
    - a card with a positive balance (used 0, 0%);
    - an excluded account and an archived account, each with a limit (both left out).
    - `--extreme`: an 11-digit limit with a 12-digit negative balance.
    - Until `feat/account-credit-limit` merges, the seed sends `creditLimit` on create only, as it does for the card today.
  - **Latest transactions:** the newest 6 rows, at distinct same-day times, include one with a single long tag, one with 3 or more tags, one with a payee and no category, and, in `--extreme`, an 11-digit amount.
  - **Cash flow:** In amounts of different lengths across the 6 months (already true).
  - **Net worth:** September within the 6 months (true until the end of February 2027; after that, the widest label is whichever month is longest in the window, and the check reads it from the page).
- Update `SKILL.md` to say what the seed now covers.

### Docs

- **`docs/plans/dashboard-grid.md`:**
  - Line 114: "**Analytics is unchanged** except the accepted two-line Cash flow table (from 25rem to 41.5rem, see `cash-flow-table.tsx`). Its two cards move out of `dashboard-view.tsx` into their own file."
  - Line 451: "Analytics looks and behaves as before, except the accepted two-line Cash flow table from 25rem to 41.5rem."
- **DESIGN.md:**
  - Layout, Grids: the eight-widget table (Decision 10) replaces the four-widget one. Remove "the free cell is the next slot".
  - Done in the shape round (step 7), on this branch: Grids (eight widgets, row rules), Tables (Latest transactions, Progress rows, Recurring widget list, Net worth list), Two-line statement, Money ("At the floor", Hide amounts), Chart (the Recurring strip, the capped-table exception), Cards (widget empty state, footer, percent headline), Badges ("overdue", "due soon"), Dates (day and month ticks), and the `meter` component. Step 19 updates them only where the build differs.
  - Inputs, the Credit limit field: in `feat/account-credit-limit`.
- **`docs/cloudflare-port/PARITY.md`** (in English, as the file is):
  - Row 107: updated by `feat/account-credit-limit`, not here.
  - Row 233: remove "credit utilization, recurring payments for 30 days" from the missing list, and add "budget, goals" to the done list.
  - Section 9: note `refAmount` on `GET /recurring`.

## Steps

Write the tests in each step first. Each step is one or more commits that pass the checks in Constraints.

0. **Branch and baseline.** `feat/dashboard-cheap-widgets` exists (cut from f5b0916 for the shape round). After `feat/account-credit-limit` merges into `staging`, rebase this branch onto `origin/staging`, so `AccountDto.creditLimit` and `refCreditLimit` are there before step 12.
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
4. **Credit limit through `LedgerDO`. Moved to `feat/account-credit-limit`** (Lead decision 1). Kept as the record of that PR's tests:
   - Tests first:
     - `api.test.ts` "accounts": POST with a limit in the base currency; in another currency with a rate (converted) and without one (422 unless `refCreditLimit` is sent); a limit of 0 needs no rate; PATCH `creditLimit` updates both columns, another user's account is a 404, and a negative value is a 422.
     - `ledger-do.test.ts`: `setCreditLimit` is serialized with `revalue` (start a revaluation, set a limit, and the final `ref_credit_limit` matches the new limit at the new base rate).
     - `packages/ledger/test/ledger.test.ts`: `applyRevalue` writes `ref_credit_limit`.
     - The settings test where the base currency changes: `refCreditLimit` follows the new base.
   - Then the code from Changes. `AccountDto` gains both fields; update the web fixtures.
5. **Credit limit field. Moved to `feat/account-credit-limit`.**
   - Tests first: `test/forms.test.tsx` covers the field shown for Credit card and Overdraft, sent on create, sent on edit only when changed, and the 422 message.
   - Then `account-form.tsx` and `account-panels.tsx`.
6. **Pure libs** (implementer): `lib/payment-days.ts`, `lib/budget-progress.ts`, `lib/goal-progress.ts` (with the move from `goals-panel.tsx`), `lib/credit-utilization.ts` and `moneyWidthEm`. Unit tests come first (see Tests).
7. **Designer shape round. Done:** the section "UI", Decision 10's grid, Decisions 11 to 13, the seed requirements, and the DESIGN.md sections, committed on this branch.
8. **`Meter`, `WidgetLink` and `WidgetEmpty`** (UI): component tests first.
9. **Recurring widget** (UI): component tests first, then the widget.
10. **Budget widget** (UI): component tests first, then the widget.
11. **Goals widget** (UI): component tests first, then the widget. `GoalsPanel` tests pass unchanged after the string move.
12. **Credit utilization widget** (UI): component tests first, then the widget.
13. **Grid and route** (UI): update the `DashboardView` tests in `components.test.tsx` first (eight regions in DOM order), then `dashboard-grid.tsx`, `dashboard-view.tsx` and `routes/_app/dashboard.tsx`.
14. **Latest transactions** (UI): tests first (6 items, the date in the caption, a popover with all tags reachable by keyboard), then the widget and the loader slice.
15. **Cash flow In box** (UI, shared with Analytics): tests first (the In box's inline width from the widest In; unchanged while hidden), then `cash-flow-table.tsx`. Check Analytics at the same widths as step 0.
16. **Net worth at 320** (UI): test first, then the widget.
17. **Sidebar handle ring** (UI, timeboxed): reproduce, fix, and tighten `sidebar-resize.spec.ts`, or record it as out of scope in the PR. Outcome: not reproduced. The focused edge's 3px line shows in the `sidebar-ring` colour at 768, 1280 and 2560px in both schemes and is on top along its whole height, so no class changed; `sidebar-resize.spec.ts` now checks the width, the colour (polled past the transition) and the hit test at the top, middle and bottom, in light and dark.
18. **e2e** (tester): update and add the specs under Tests. Time each test, and split any that takes 10s or more.
19. **Docs**: DESIGN.md where the build differs from the shape round, and PARITY.md (row 233, section 9).
20. **Designer polish, then review.** Take after screenshots at step 0's widths and modes with both seeds. Then the verifier and ui-critic run (the colour grep, no `components/ui` edits, no new dependency, money through big.js), then the full checks, then the PR into `staging`. The PR body asks the user to merge it because of the seed change.

## Tests

### Unit (vitest; web in jsdom, API and ledger in the workers pool)

`test/payment-days.test.ts`:

- A monthly payment due in 10 days lands on day 10, and the window has 31 days.
- A weekly payment repeats on 5 days.
- An overdue payment counts on day 0 with `overdue`, and its later occurrences keep their own days.
- `due-soon` is set for days 0 to 3 only when `today` is known, and never before hydration (`today = null`).
- Overdue beats due soon on day 0, in either input order.
- Income goes to `in` and expenses to `out` (the chart draws `out` only; `in` feeds the rest row).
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
- `available` is limit − used per row and in the total, below 0 at 112%.
- With no limits the total share is `null`.

`test/lib.test.ts`: `formatDayMonth('2026-12-19')` is "19 Dec". Add `moneyWidthEm` cases. `"USD 1,234.56"` equals `budgetEm` of the same text, and the result does not depend on the Hide amounts state.

`test/dashboard-widgets.test.tsx` (new blocks):

- **`Meter`:**
  - Shown: `aria-valuenow` capped at 100, the percent text, and the tone class.
  - `share === null`: "—" and the caller's `aria-valuetext`.
  - Hidden (through the Hide amounts provider, not a prop): no `aria-valuenow`, `aria-valuetext="progress hidden"`, an empty percent box, and no tone class.
- **`WidgetEmpty`:** the sentence and the link.
- **`RecurringWidget`:**
  - Rendered with fake timers set to a day whose `useLocalToday` differs from `loadedOn`.
  - The headline "Going out in the next 30 days" sum and "{n} payments · {m} overdue".
  - One bar chart (`role="img"`, "Going out by day, next 30 days") with one series; its three ticks read "Today", day 15 and day 30.
  - At most 5 table rows in order; with more, the rest row's "{k} more on Recurring" link, "through {date}" and its out and in sums.
  - An overdue row gets the "overdue" badge.
  - A row due tomorrow gets "due soon" after hydration, and an empty badge slot in the server render (render with the hydrated flag off, then on).
  - The `null` `refAmount` row's account caption ends in "· no exchange rate", and the note under the table.
  - Both empty states.
- **`BudgetWidget`:**
  - The headline "Left in {month}" and "Overspent in {month}" with "−" in the text.
  - The over line spells "overspent" and shows "120%"; the assigned-0 line shows "—".
  - Table columns Spent, Budget and Left (in jsdom both shapes are in the DOM; assert by role and name).
  - "{n} more on Budget" and "Not in any line".
  - The empty state and the `null` error state.
  - Hidden: "Left in {month}" for an over budget, no percent, no "overspent", and every meter hidden.
- **`GoalsWidget`:** the order, "{backed} of {target}", "Target {date}", the status text, the rate-missing line, "{n} more on Goals" and the empty state. Hidden: `PROGRESS_HIDDEN` and every meter hidden.
- **`CreditUtilizationWidget`:**
  - The headline share, the Used, Limit and Available terms, and the rows sorted by share.
  - "over limit" at 112%, in the headline and on the row.
  - The account currency is used per row.
  - "—" with "no total" when no row has a base value.
  - The empty state.
  - Hidden: the share reads "••••" (named "share hidden"), and the meters and "over limit" are hidden.
- **`LatestTransactionsWidget`** (updated):
  - 6 items are rendered and the 6th row has the 3-column class.
  - The caption is "{category or account} · {date}" with the date in `<time>`.
  - A row's tag group is one button, named by its visible text; it opens a popover listing every tag in full. A row with one tag has a button too; a row without tags has none.
  - The "lists at most five lines" test becomes "renders six lines, the sixth only from 3 columns".
- **`CashFlowTable`:** the In box's `--in-box` is set from the widest In and is the same while hidden.
- **`NetWorthWidget`:** the month cell keeps one line (no `whitespace-normal`) and gets the narrow list classes.

`test/components.test.tsx`:

- `DashboardView`: eight regions in DOM order (Net worth, Latest transactions, Cash flow, Expenses structure, Recurring, Budget, Goals, Credit utilization). The no-accounts message and no regions stay as before.
- Hidden: no `/[A-Z]{3}\s\d/` anywhere in the view.
- `describe('Money colour')` moves here (step 1).

API (`apps/api/test/api.test.ts`): as in step 3. The credit-limit form, API, `LedgerDO` and ledger tests are in `feat/account-credit-limit`.

`test/amount-output.test.ts`, `test/colour-rules.test.ts` and `test/tokens.test.ts` pass unchanged. They cover the new files on their own.

### e2e (Playwright)

Each test runs in under 10 seconds. Data goes in through `/api` (the `sharedUser` and `client.send` pattern), never through forms.

**`e2e/dashboard.spec.ts`**: extend the seed with:

- a credit card with limit 1,000 and balance −600, plus an overdraft with limit 500 and balance −450 (`creditLimit` through the API from `feat/account-credit-limit`);
- a budget line "Food" assigned 30 (so the 40 expense is over) and "Fun" assigned 100;
- an active goal backed 50% with a target date;
- a monthly rule due tomorrow and one 3 days overdue.

Then add these tests:

1. **The four new widgets show their figures.**
   - Recurring: the "overdue" and "due soon" badges, the "Going out by day, next 30 days" chart, and table rows.
   - Budget: "Food" with "overspent", a "−" Left amount and "133.3%".
   - Goals: "50%" and "Target …".
   - Credit utilization: the total "70%" (1,050 of 1,500), the overdraft row first at "90%", and the card at "60%".
2. **Widget links.** "Open recurring", "Open budget" (with `?month=`), "Open goals" and "Open accounts".
3. **Budget follows the month.** "Previous month" shows "No budget for {month}."; Recurring, Goals and Credit stay the same.
4. **Latest transactions tags.** Tab to a row's tag group and press Enter: a popover lists every tag. Esc returns focus to the trigger. A tap does the same with `hasTouch`, and the trigger's hit area is at least 44px high on a coarse pointer.

**`e2e/local-today.spec.ts`**: add tests under `test.use({ timezoneId })`, one per zone:

- `America/Los_Angeles`: a rule due on the local today shows "due soon" and not "overdue" on the dashboard, though the UTC day is later.
- `Pacific/Kiritimati` (UTC+14): a rule due on the UTC today is "overdue" only if it is before the local today.
- Both check `watchHydration(page)` has no errors, and the Recurring row count matches `/recurring` at 30 days.

**`e2e/dashboard-layout.spec.ts`**:

- `Id` adds the four new ids, and `toHaveCount(8)`.
- `layoutAt` gets the rows and spans from Decision 10 for 1280, 1920 and 2560.
- 320 and 375 stack eight in DOM order.
- Recurring sits at row 2, column 3 at 2560, and keeps its height (`self-start`) at 12M.
- At 1280 (2 columns) Goals and Credit utilization each span both columns.
- The last row's cards keep their own height at 1920 and 2560 (`self-start`): no card in it is taller than its content by more than 1px. Recurring and Budget end together at 1280 and 1920.
- One test per width, so each stays under 10s.
- The 11- and 12-digit block covers the new widgets: every `[data-slot="money"]` stays inside its box (the existing check), and nothing scrolls sideways at 320, 375, 1280, 1920 and 2560.
- Latest transactions: every title is at least 80px wide (or its full width) beside its tags. Check that titles are wider at 1280 than on staging; the PR records the before and after numbers.
- Net worth: at 320 every month label is one line high (`getClientRects().length === 1`, or height ≤ line height).
- Cash flow at 1280 (two-line statement): the right edges of all In amounts are equal (±1px).

**`e2e/hide-amounts.spec.ts`**:

- The dashboard table count rises from 4 to 7: Net worth, Latest transactions, Cash flow, Expenses structure, Recurring, Budget and Credit accounts. Goals is a list.
- At 375, 1280 and 2560, compare the box of every `[data-widget]`, headline, figure, meter, Recurring badge slot and table cell, hidden against shown.
- At 1280, hidden: `#main` has no `FIGURE`, and there is no "overspent" or "over limit" text. Every `[data-slot="progress"]` has no `aria-valuenow`. The Credit headline reads "••••". Badges, dates and counts stay.

**`e2e/a11y.spec.ts`**: the dashboard row keeps `expectMutedChartTicks` and `expectChartsOutOfTabOrder`, which now cover the Recurring chart. axe runs at 375 and 1280 in both colour schemes, with amounts shown and hidden. No new violations.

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
- **Hide amounts leaks.** A full red bar, "overspent" or "over limit" would give hidden amounts away. The Goals rule applies to all meters; the unit tests and `hide-amounts.spec.ts` check it.
- **Hydration.** Recurring changes its window and labels after hydration in time zones away from UTC, as the Recurring page does. Badges sit in fixed slots, so nothing moves. Rows can be added or removed at the window's edges, which is accepted, as on Recurring. The `local-today.spec.ts` checks and `watchHydration` catch a mismatch.
- **Tall widgets.**
  - A daily rule gives Recurring 31 occurrences (5 rows and the rest row), and budget lines and goals are capped at 6. The `--extreme` seed covers both.
  - At 2560, Recurring beside a 12M Cash flow is `self-start`, so it never stretches.
  - The grid's last row is `self-start` (Decision 10); Recurring is capped at 5 rows and a rest row.
- **Latest transactions at 7.5rem.** 12-digit amounts no longer fit at 12px. This is accepted as outside the bound (Lead decision 2). The extreme layout check uses 11 digits for this widget.
- **The popover adds Tab stops** (at most 6, one per row with tags). Rows without tags add none.
- **Seed timing.** If `seed.mts` runs near midnight UTC, `dayOf(0, …)` can still clamp to today. The distinct times fix only the order within a day.
- **The sidebar ring fix** could need `components/ui/sidebar.tsx`. If so, it moves out of scope (step 17) and the PR lists it.
- **Upstream drift.** Overdue counting differs from upstream on purpose: we list every unrecorded occurrence, as Recurring does. The PR says so.

## Acceptance

- [ ] Branched from `origin/staging`. The PR goes into `staging`, and its body asks the user to merge (seed change).
- [ ] `/dashboard` shows eight `WidgetCard` regions in DOM order: Net worth, Latest transactions, Cash flow, Expenses structure, Recurring, Budget, Goals, Credit utilization.
- [ ] The places match the table in Decision 10 at 1, 2, 3 and 4 columns (`dashboard-layout.spec.ts` at 320, 375, 1280, 1920 and 2560, at 6M and 12M). The 2560 free cell holds Recurring. No card is a tall, mostly empty panel.
- [ ] Recurring shows the 31-day outflow chart; the headline, the 5 rows and the rest row carry its figures. "overdue" and "due soon" badges come from the time-zone-safe helpers. There are no hydration errors in `America/Los_Angeles` or `Pacific/Kiritimati`.
- [ ] Budget follows the month. Overspent lines say "overspent" with a "−" amount and the percent as text.
- [ ] Goals shows active goals with progress, "{saved} of {target}", the status and target dates.
- [ ] Credit utilization shows the total and a table per account. More in use than the limit (compared on the amounts with big.js, not the rounded share) reads "over limit"; exactly at the limit it reads 100% with no word.
- [ ] Credit utilization reads `creditLimit` and `refCreditLimit` from `AccountDto` as `feat/account-credit-limit` ships them; this branch adds no API or form change for them.
- [ ] **No D1 migration.**
- [ ] Every chart has a table, no chart is a Tab stop (`a11y.spec.ts`), and every progress bar prints its figure.
- [ ] Hide amounts moves no widget, figure, meter, badge slot or table cell at 375, 1280 or 2560 (`hide-amounts.spec.ts`). Meters, percentages and over words are hidden, the Credit headline reads "••••", and dates, counts and badges stay.
- [ ] Light and dark: axe shows no new violations at 375 and 1280, and the chart ticks are muted in both modes.
- [ ] Extreme data (11–12 digit amounts, long names, a daily rule): nothing overflows its box and nothing scrolls sideways from 320 to 2560, in light and dark.
- [ ] Empty states: no accounts (one message), no rules, nothing due, no budget lines, no active goals, no credit limits, and a budget that failed to load. Each is centred in its panel with its link.
- [ ] Every tag of a Latest transactions row is reachable by keyboard and touch through its tag group (one Tab stop per row).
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
- [ ] DESIGN.md matches the build (the shape round wrote Grids, Tables, Money, Chart, Cards, Badges, Dates and the `meter` component) and PARITY.md (row 233, section 9) is updated.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test && pnpm -F @mt/web e2e` pass.

## Open questions for the user

Questions 1 to 3 were answered by the lead before the shape round (see Lead decisions 1 to 3).

1. ~~Credit limit field in this PR or its own?~~ Its own PR, first: `feat/account-credit-limit`.
2. ~~Latest transactions amount: 7.5rem or 8.5rem?~~ 7.5rem, bound 11 digits.
3. ~~Progress bars and percentages while hidden?~~ Hidden, as on Goals; nothing moves.
4. **Recurring capped at 5 rows with a rest row.** The table no longer lists every day the chart draws; the rest row gives their sums and links to Recurring. DESIGN.md records it as an exception to the Chart Text Rule. Accept, or list every occurrence (a daily rule makes a 1,500px card)?
5. **Recurring chart draws outflow only** (the plan had an `in` series). Income is listed in the table and summed in the rest row. Accept?
6. **"due soon" instead of "due"** for the badge within 3 days. Accept?
7. **"overspent" instead of "over budget"** on Budget, the Budget page's word. Accept?
8. **Recurring page vs widget:** the widget shows "overdue" as a badge in a slot under the date; the Recurring page shows it as a caption in `text-destructive`. Should the page move to the badge in a later PR, so the two agree?
9. **Empty states of Latest transactions and Expenses structure** move to the centred `WidgetEmpty` with the same words, so all eight widgets agree. In scope here, or a follow-up?
