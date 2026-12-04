# Dashboard widget grid

| Branch                | Cut from                                          | PR into   | Roadmap                                              |
| --------------------- | ------------------------------------------------- | --------- | ---------------------------------------------------- |
| `feat/dashboard-grid` | `origin/staging`, after `fix/ui-followups` merges | `staging` | Phase 1.2 in `docs/plans/moneymatter-gap-roadmap.md` |

## Goal

The dashboard becomes a grid of card widgets, laid out like the moneymatter.app demo dashboard. We copy the layout, not the colours: our Kumo tokens and shadcn components stay.

The user gets four widgets, all built from data the API already returns:

- **Net worth**: today's figure, the change in the chosen month, and month-end values. It sits where the demo has Balance trend, and stays there until Balance trend exists.
- **Latest transactions**: payee initials, tags as badges, amount and date, and a link to Transactions.
- **Cash flow**: the month's net result, Income, Expenses and Saved (savings rate), and an income/expenses bar chart. A 6 or 12 months switch sets how many months the chart covers. It opens on 6. A table under the chart holds the same figures.
- **Expenses structure**: the month's total spending, a donut with the total in its centre, and a table of categories with share and amount.

The period is one month. The month switcher stays as it is (previous and next month in the header). Hide amounts masks every figure, and nothing moves when it is toggled. The grid has slots ready for the next widgets, but this branch does not build them.

Out of scope, each in its own branch:

- `feat/dashboard-cheap-widgets`: Recurring (next 30 days), Budget, Goals, Credit utilization.
- `feat/analytics-balance-history`: Balance trend. It replaces the body of the Net worth widget.
- `feat/analytics-category-monthly`: Categories watchlist, and "vs previous period" on Expenses structure.
- `feat/dashboard-customize`: the Customize sheet (turn widgets on and off, change their order). Every widget starts on.
- Multi-month periods ("Last 3 months", "This year" and similar). They need the Phase 2.5 API.

## Constraints

- **Order.** Implementation starts only after `fix/ui-followups` is merged into `staging`. That branch changes `dashboard-view.tsx`, `charts.tsx` and the shared `Money` component (`components/money.tsx`). It fixes KPI overflow with 11-digit amounts, the Recent transactions card height, the income/expense bar width at 2560px, and legend wrapping on a phone. Read its diff first, and carry each of its fixes into the new widgets (see "Carry over from `fix/ui-followups`"). Use `Money` as that branch leaves it.
- **shadcn only.** Every component this plan needs is already in `apps/web/src/components/ui`: `card`, `chart`, `table`, `badge`, `avatar`, `toggle-group`, `toggle`, `tooltip`, `button`. Nothing needs `pnpm dlx shadcn@latest add`. If something turns out to be missing, add it with that command from `apps/web`. Never write a component by hand. No file in `components/ui/` changes.
- **Charts** only through shadcn `Chart` (`components/ui/chart.tsx`, Recharts). The Chart Text Rule applies: every chart has a table or list with the same figures next to it.
- **Colour.** Kumo semantic tokens only: no palette classes, no hex values, no `dark:` colour classes (`test/colour-rules.test.ts`).
- **Money.** Amounts are decimal strings, handled with big.js. They are shown only through `Money`. Percentages are computed with big.js and turned into a number only at the end, for `formatPercent`. Plot values may be numbers, but only for drawing (DESIGN.md, Chart).
- **Hide amounts.** Every figure is masked, and toggling it moves nothing. Number columns keep fixed widths (`table-fixed`), and headline figures sit on lines with a fixed height. Percentages stay visible, as DESIGN.md says ("Text outside `Money` stays").
- **Upstream.** `legacy/moneymatter/packages/frontend/src/pages/dashboard` and `components/widgets/*` are a behaviour spec only. Copy no code.
- **Checks.** Every commit passes `pnpm -F @mt/web exec tsc --noEmit && pnpm -F @mt/web test`. Before the PR: `pnpm format:check && pnpm typecheck && pnpm test && pnpm -F @mt/web e2e`.
- **Comments** describe the current code, not its history or future plans.

## Facts found on `origin/staging`

1. `routes/_app/dashboard.tsx` loads `getOverviewFn({ month })`, which gets 6 months of trend, plus `listCategoriesFn()` and the first page of `listTransactionsFn({})`. It keeps the first 5 transactions.
2. `components/dashboard-view.tsx` exports three things:
   - `DashboardView`: four KPI cards (Net worth, Income, Expenses, Net result), then `CashFlowCard` with Recent transactions, then `SpendingCard`.
   - `CashFlowCard` and `SpendingCard`: also used by **`routes/_app/analytics.tsx`**.
3. `components/charts.tsx` exports three things:
   - `TrendChart`: income and expenses as paired bars, with hatched expenses.
   - `SpendingStructure`: the ring plus the legend list `ul[aria-label="Spending structure"]`.
   - `trendTooltipFormatter`: also imported by `test/hide-amounts.test.tsx`.
4. The `OverviewDto` fields (`packages/shared/src/index.ts`):
   - `month`, `currencyCode`, `netWorth` (today's figure).
   - `totals` (income, expense and net of the month).
   - `byCategory` (net spending of the month, largest first).
   - `trend` (one row per month, oldest first).
   - `netWorthTrend` (net worth at each month's end).
   - `GET /analytics/overview` takes `month` and `months` (1 to 24, default 6). No API change is needed.
5. `MonthNav` (`components/month-nav.tsx`) is used by `/dashboard`, `/budget` and `/analytics`. Its links set `search={{ month }}`, which drops any other search parameter.
6. `AccountAvatar` (`components/account-avatar.tsx`) draws a letter on a tint picked from an id. It is used by `sidebar-accounts.tsx` and `user-menu.tsx`.
7. `transactions-table.tsx` names rows by payee first, then note, with tags as text. `lib/transfers.ts` has `transferName`.
8. Upstream behaviour (spec only):
   - The grid is `grid-cols-1 md:grid-cols-2 xl:grid-cols-3` with a dense flow. Balance trend spans 2 columns.
   - The savings rate is net ÷ income. There is none when income is 0.
   - Cash flow compares the month with the month before.
   - The period is a from/to date range with presets (current month, last 3, 6 and 12 months, this year, previous year).
9. The demo, captured live on 2026-12-03:
   - 1280px and 2560px: 3 columns. Row 1: Balance trend (2 columns), then Latest transactions. Row 2: Cash flow, Expenses structure, FIRE. Row 3: Watchlist, Credit utilization, Recurring.
   - Every widget has a title row with an ↗ link to its full page.
   - Phone: one column.
   - Shots are in the session scratchpad (`shots/demo/dashboard-{1280,2560,375}-*.png`). If they are gone, capture new ones with headless Playwright: moneymatter.app → "View live demo".

## Decisions

The owner settled these on 2026-12-03:

1. **Net worth:** a Net worth widget fills the Balance trend slot until Balance trend exists.
2. **Cash flow history:** opens on 6 months; 12 months is the other choice.
3. **Period:** one month only for now; multi-month presets come with the Phase 2.5 API.
4. **Columns at 1280px:** 2, not the demo's 3.
5. **Default widgets once Customize exists:** every widget is on.

What follows from them, and the layout choices made in this plan:

- **`MonthNav` stays the period switcher** (decision 3), with no change to its look. Multi-month presets need spending by category over a range, and that API arrives with Phase 2.5. Summing 3 months for Cash flow while Expenses structure shows 1 month would also mix two periods on one page.
- **The toggle group sets the Cash flow history** (decision 2). It lives in the Cash flow header and offers "6 months" and "12 months". It is saved in the URL as `?months=12`, and no parameter means 6, so a reload or a shared link keeps it. It sits next to the chart it changes, not at page level, because it changes only that chart.
- **The KPI strip goes away** (decision 1), as in the demo:
  - Income, Expenses and Net result move into Cash flow.
  - Net worth moves into its own widget, in the Balance trend slot.
- **Columns follow the content width, not the window** (decision 4). The sidebar can be resized up to 800px, so the window width says little about the space left for the grid. The grid is a named container (`@container/dashboard`) and gains columns at fixed content widths:

  | Content width   | Columns | Typical window (default 20rem sidebar) |
  | --------------- | ------- | -------------------------------------- |
  | under 48rem     | 1       | phone, tablet                          |
  | 48rem (768px)   | 2       | 1280px                                 |
  | 72rem (1152px)  | 3       | 1920px                                 |
  | 120rem (1920px) | 4       | 2560px                                 |

  Three columns at 1280px would leave each card about 290px wide: too narrow for a 4-column table and 11-digit amounts. The demo shows the cost, with titles wrapping and names cut off.

- **Places** come from one list in `dashboard-grid.tsx` (`DASHBOARD_LAYOUT`, an `id` and a `place` class string each), so that later widgets only add a row to it. Cash flow is the tallest widget (a row per month, twelve at 12M), so from 2 columns it takes the last column and two rows, and the others fill the columns beside it:

  | Columns | Rows                                                      |
  | ------- | --------------------------------------------------------- |
  | 1       | NW / LT / CF / ES                                         |
  | 2       | NW NW / LT CF / ES CF                                     |
  | 3       | NW LT CF / ES ES CF                                       |
  | 4       | NW NW LT CF / ES ES · CF (the free cell is the next slot) |

  The last row is flexible (`grid-rows-[auto_auto_1fr]` at 2 columns, `[auto_1fr]` from 3), so a taller Cash flow grows only that row. Expenses structure is `self-start` and keeps its own height. Round 1 of the review had the first version (equal-height rows, NW | LT CF | ES), where Cash flow's 12 months stretched every card in its row and left them mostly empty from 1280 to 2560px.

- **Every widget shows by default** (decision 5). `DASHBOARD_LAYOUT` lists every built widget, and the grid renders all of them. Customize will later store which ones are off; with nothing stored, all are on.
- **Cards in the first row share a height** (the grid's default stretch). Each card's panel (`CardContent`) gets `flex-1`, so the panel fills the card. Expenses structure does not stretch (see Places).
- **Cash flow keeps all 12 rows at 12M** (the Chart Text Rule): its two-row span gives the table its height, so it is neither cut nor scrolled.
- **No income/expense split bar.** The demo has one, but `Progress` is orange, and orange means "act" here (The Orange Means Act Rule). The Income, Expenses and Saved figures already say the same thing as text.
- **Analytics is unchanged** except the accepted two-line Cash flow table (from 25rem to 41.5rem, see `cash-flow-table.tsx`). Its two cards move out of `dashboard-view.tsx` into their own file.

## Changes

All paths are under `apps/web/src/` unless noted.

### New: `lib/dashboard-figures.ts`

Pure functions, using big.js, with no React.

- `sumDecimals(values: string[]): string`: the big.js sum, as a decimal string (`"0"` when the list is empty).
- `savingsRate(income: string, net: string): number | null`: net ÷ income × 100, rounded half-up to 1 decimal. Returns `null` when income ≤ 0.
- `percentChange(current: string, previous: string): number | null`: (current − previous) ÷ |previous| × 100, rounded half-up to 1 decimal. Returns `null` when previous is 0.

### Changed: `lib/format.ts`

- Add `formatChangePercent(percent: number): string`. It prints "+94.7%" or "−12%", using the true minus (`MINUS`) and `formatPercent` for the figure. Zero prints "0%" with no sign.

### New: `lib/latest-transactions.ts`

- `latestItems(transactions: TransactionDto[], count: number): LatestItem[]`, where:

  ```ts
  type LatestItem =
    | { kind: 'transaction'; transaction: TransactionDto }
    | { kind: 'transfer'; id: string; time: string; from: TransactionDto | null; to: TransactionDto | null };
  ```

  - The two legs of a transfer become one item, at the position of its first leg.
  - A leg whose other leg is not on the page becomes a transfer item with only `from` or only `to`.
  - It returns at most `count` items.

### Changed: `components/charts.tsx` (shared with Analytics)

- Split `SpendingStructure` into two parts:
  - `SpendingRing({ slices, className, children })`: the ChartContainer and the Pie, exactly as today. `children` is drawn on top of the ring's centre, as an absolutely positioned HTML layer that ignores the pointer.
  - `ChartSwatch({ series })`: the swatch span (its shape and colour).
- `SpendingStructure` becomes `SpendingRing` + the legend list, built from `ChartSwatch`. Its output is unchanged.
- Leave `TrendChart` and `trendTooltipFormatter` as they are after `fix/ui-followups`.
- **Consumers:**
  - `SpendingStructure`: `SpendingCard` (Analytics).
  - `SpendingRing` and `ChartSwatch`: the new Expenses structure widget.
  - `TrendChart`: `CashFlowCard` (Analytics) and the new Cash flow widget.
  - `trendTooltipFormatter`: `test/hide-amounts.test.tsx`.

### New: `components/cash-flow-table.tsx`

- Move the "Income and expenses by month" table out of `CashFlowCard`, unchanged, as `CashFlowTable({ overview, currency, worthAndBars })`.
- `worthAndBars` turns on the "Net worth at month end" column (from 52.5rem) and the bars column (from 62.5rem). Analytics passes `true`; the dashboard widget passes `false`.
- From 25rem to 41.5rem the table is a two-line statement (the month and Net, then In and Out). In's amount starts right after "In" (8px). **Accepted change on Analytics:** its Cash flow card shows the same two-line table at those widths, where it used to show one line per figure.
- The `Bar` helper moves with it.

### New: `components/analytics-cards.tsx`

- Move `CashFlowCard` and `SpendingCard` here from `dashboard-view.tsx`, unchanged.
- `CashFlowCard` uses `CashFlowTable` with `worthAndBars`.
- Update the import in `routes/_app/analytics.tsx`. That is its only consumer.

### New: `components/dashboard/widget-card.tsx`

- `WidgetCard({ id, title, action, children, className })`:
  - A `Card variant="layer"` with `role="region"`, `aria-labelledby={`${id}-title`}` and `data-widget={id}`.
  - `CardHeader` with `CardTitle` (`role="heading"`, `aria-level={2}`, `className="text-lg"`) and, when `action` is given, a `CardAction` with `flex items-center gap-1 row-span-1`, so the strip has no empty second row and stays 44px tall.
  - `CardContent` with `flex-1 min-w-0`.
- `WidgetLink({ to, label })`: a TanStack `Link` styled with `buttonVariants({ variant: 'ghost', size: 'icon-sm' })`. It shows an `ArrowUpRight` icon (`aria-hidden`), has `aria-label={label}`, and a shadcn `Tooltip` with the same text. On a touch screen it is 44px, as all controls are.

### New: `components/dashboard/net-worth-widget.tsx`

- Title "Net worth". Action: `WidgetLink` to `/accounts`, "Open accounts".
- **Headline:** `Money amount={overview.netWorth}` (plain level, `fit="100cqi"`, `fitMin="14px"`), with the caption "Today".
- **Change:** "Change in {monthLabel(month)}" with `Money change` for (this month's end − last month's end), from `netWorthTrend` via big.js. A Badge (`success` when up, `danger` when down, `outline` when 0) shows `formatChangePercent(percentChange(...))`, with an `ArrowUpRight` or `ArrowDownRight` icon (`aria-hidden`). The Badge sits on the caption line, after "Change in …", and the change has the line under it to itself. The Badge is left out when the percent is `null`. The sign is in the text, so colour only repeats it.
- **Table:** "Net worth at month end", the last 6 entries of `netWorthTrend`, newest first. Columns: Month (row header, free width) and Net worth (`w-44`, right). `table-fixed`.
- **Layout:** the card is a `@container`. Below 42rem the headline block and the table stack. From 42rem they sit side by side (`@2xl:grid-cols-2`); this happens when the card spans 2 columns.

### New: `components/dashboard/cash-flow-widget.tsx`

- Title "Cash flow". Action:
  - A `ToggleGroup` (`type="single"`, `variant="outline"`, `size="sm"`, `aria-label="Months shown"`) with items "6M" and "12M", each with `aria-label` "6 months" and "12 months". "6M" is on when `months` is absent.
  - Then `WidgetLink` to `/analytics` with the current `month`, "Open analytics".
  - When Radix sends an empty value (a click on the item that is already on), ignore it.
  - On change, call `navigate({ to: '/dashboard', search: (prev) => ({ ...prev, months: value === '12' ? 12 : undefined }), resetScroll: false })`, so the page keeps its scroll position and the toggle keeps the focus.
- **Headline:** `Money amount={totals.net} change fit="100cqi" fitMin="14px"`, with the caption `monthLabel(month)`. A Badge with `formatChangePercent(percentChange(totals.net, previous month's net))` and the caption "vs previous month" sits at the right of the figure from a 24rem panel, where the figure keeps at least 12.25rem; a wider badge wraps to its own line, still at the right. Below 24rem it has its own line under the figure. Left out when `null`.
- **Figures:** a `dl` in a 3-column grid with Income (`Money flow="in"`), Expenses (`Money flow="out"`) and Saved (`formatPercent(savingsRate(...))`, or "—" with the sr-only text "no income" when `null`).
  - Each figure is a `@container`.
  - The figure is one line at `text-lg leading-7` and shrinks by its length (`fit="100cqi"`).
  - Below a 34rem `figures` container the grid is one column, with each label and figure on one row (`flex justify-between`).
- **Chart:** `TrendChart` with the `trend` months (6 or 12), `className="h-48"`.
- **Table:** `CashFlowTable` with `worthAndBars={false}`.
- **Empty:** when every income and expense in `trend` is 0, the card shows "No income or expenses in the last {n} months." and no chart or table. The figures stay, at USD 0.00.

### New: `components/dashboard/expenses-structure-widget.tsx`

- Title "Expenses structure". Action: `WidgetLink` to `/analytics` with the month, "Open analytics".
- **Headline:** `Money amount={sumDecimals(byCategory amounts)}`, with the caption `monthLabel(month)`.
- **Ring:** `SpendingRing` with `className="size-48"` and no chart margin (2 × 92px outer, a 142px hole). Its centre shows "Total" and `Money` of the same sum.
  - The centre layer is `aria-hidden="true"`: the headline already says the total.
  - It is HTML, not SVG text, so it goes through `Money` and Hide amounts masks it.
- **Table:** "Spending by category", with the slices from `toSlices` (6 categories and "Other"). It is `table-fixed`, with these columns:

  | Column   | Width                  | Content                                                |
  | -------- | ---------------------- | ------------------------------------------------------ |
  | Category | free width, row header | `ChartSwatch`, then the name, cut short with a `title` |
  | Share    | `w-16`, right          | percent, with "<0.1%" as `SpendingStructure` does      |
  | Spent    | `w-36`, right          | `Money`                                                |

  The swatch replaces the legend: this table is both the legend and the Chart Text Rule table.

- **Layout:** the card is a `@container/expenses`. The total and the ring sit above the table, and beside it from a 44rem card (`@min-[44rem]/expenses`), in two equal columns as on Net worth. From an 80rem card they keep a 20rem column and the table stops at `max-w-3xl`. On the Dashboard the card spans 2 columns from 3 columns on and keeps its own height (`self-start`).
- **Empty:** "No spending this month." (the same words as today; the e2e test uses them).

### New: `components/dashboard/latest-transactions-widget.tsx`

- Title "Latest transactions". Action: `WidgetLink` to `/transactions`, "Open transactions".
- Data: `latestItems(recent, LATEST_COUNT)`. `LATEST_COUNT` is 5, or whatever count `fix/ui-followups` settles on.
- A caption above the table: "Most recent, all months" (the list ignores the month switcher).
- **Table:** "Newest transactions", `table-fixed`, with an sr-only header row ("Transaction", "Amount"), so the grid stays calm. Two columns:
  - **Transaction** (free width). It holds:
    - An avatar: `AccountAvatar` with `className="size-8"`. The id is `payeeId ?? categoryId ?? id`; the name is the row title.
    - The title: the payee name, else the category path, else the note, else "Transaction". It is `truncate`, with a `title`, and comes first: the line is a container (`@container/line`) and the tags take only the room left.
    - Tag badges (`Badge variant="outline"`), by the line's width: from 26rem the first two names (`max-w-24`) and "+N"; from 18rem the first name (`max-w-20`) and "+N"; below 18rem one badge with a `Tag` icon and the count (sr-only " tag"/" tags"). Each badge's `title` lists the tags it stands for. Beside named badges the title keeps at least 7.5rem.
    - A caption line: the category, when the title is the payee; else the account name.
  - **Amount** (`w-44`, right). `Money` with `flow` from the type, then `<time>` with `formatDate`, as a caption on the line below.
- **Transfer row:**
  - The avatar is an `Avatar` with an `ArrowLeftRight` icon fallback (`aria-hidden`).
  - The title is "Transfer". The caption is "{from account} → {to account}", with the arrow `aria-hidden` and an sr-only " to ". With one leg only, the caption reads "from {account}" or "to {account}".
  - The amount is `Money` of the outgoing leg in its own currency, with no `flow` (a transfer is neither income nor an expense).
- **Empty:** "No transactions yet."
- The page reads account, tag and payee names from the loader (see the route below).

### New: `components/dashboard/dashboard-grid.tsx`

- `type DashboardWidgetId = 'net-worth' | 'latest-transactions' | 'cash-flow' | 'expenses-structure'`.
- `DASHBOARD_LAYOUT: { id: DashboardWidgetId; place: string }[]`, in this order, with literal classes so Tailwind finds them. Every widget in it is shown.
  - net-worth: `@3xl/dashboard:col-span-2 @6xl/dashboard:col-span-1 @min-[120rem]/dashboard:col-span-2`
  - latest-transactions: `''`
  - cash-flow: `@3xl/dashboard:col-start-2 @3xl/dashboard:row-span-2 @3xl/dashboard:row-start-2 @6xl/dashboard:col-start-3 @6xl/dashboard:row-start-1 @min-[120rem]/dashboard:col-start-4`
  - expenses-structure: `self-start @6xl/dashboard:col-span-2`
- `DashboardGrid({ children: Record<DashboardWidgetId, ReactNode> })` renders:

  ```text
  <div className="@container/dashboard">
    <div className="grid grid-cols-1 gap-4 @3xl/dashboard:grid-cols-2 @3xl/dashboard:grid-rows-[auto_auto_1fr] @6xl/dashboard:grid-cols-3 @6xl/dashboard:grid-rows-[auto_1fr] @min-[120rem]/dashboard:grid-cols-4">
      …each child in DASHBOARD_LAYOUT order, wrapped in a div with min-w-0 and its place classes
    </div>
  </div>
  ```

  Later widgets, and the saved layout from Customize, plug in here.

### Rewritten: `components/dashboard-view.tsx`

- `DashboardView({ overview, categories, recent, accounts, tags, payees })` renders `DashboardGrid` with the four widgets.
- If `accounts.length === 0`, it renders one empty message instead of the grid: "Add an account first to see your dashboard." with a link to `/accounts`. This follows DESIGN.md, Page states: one empty message, not four.
- The KPI strip, `CashFlowCard`, `SpendingCard` and the old Recent transactions card leave this file.

### Changed: `routes/_app/dashboard.tsx`

- `validateSearch` adds `months?: 12`. Only the number 12 (or the string "12") is kept; anything else is dropped.
- `loaderDeps` adds `months`.
- The loader calls `getOverviewFn({ data: { month, months: months ?? 6 } })`. It adds `listAccountsFn()`, `listTagsFn()` and `listPayeesFn()` to its `Promise.all`, as `/transactions` does, and passes them on.
- The header keeps `h1` on the left and `MonthNav` on the right; below 640px `MonthNav` has its own line (`max-sm:basis-full`), so the web font no longer moves it from beside the title to under it (CLS 0.146 → 0.0004 at 375px).

### Changed: `components/month-nav.tsx` (shared with `/budget` and `/analytics`)

- Its links use `search={(prev) => ({ ...prev, month: shiftMonth(month, ±1) })}`, so `?months=12` survives a month change.
- `/budget` and `/analytics` have no other search parameters, so nothing changes for them. If the typed router objects to the union `to`, narrow it per route with a cast-free overload, not `as any`.

### Docs

- **DESIGN.md:**
  - Layout, "Grids": replace the widget grid sentence with the container rule, the places table above and the flexible last row.
  - Cards: dashboard widgets are `WidgetCard`s. The KPI strip sentence goes.
  - Chart: a donut's centre text is an HTML layer through `Money`, and is `aria-hidden` when a headline says the same figure.
- **`docs/cloudflare-port/PARITY.md`, section 11** (rows in Polish, no diacritics, as the file uses):
  - Row "Dashboard: wartosc netto, miesiac, struktura wydatkow, trend miesieczny": rename it to "Dashboard: siatka widzetow (wartosc netto, cash flow, struktura wydatkow, ostatnie transakcje), miesiac i 6/12 miesiecy historii", status Zrobione, file `components/dashboard/*`.
  - Row "Widzety dashboardu: …": note "Siatka i 4 widzety sa (`feat/dashboard-grid`); brakuje: trend salda, watchlist, wykorzystanie kredytu, cykliczne 30 dni, FIRE, wlasny uklad". Status stays W toku.

### Carry over from `fix/ui-followups`

After rebasing, check that each fix still holds in its new home:

| Fix in `fix/ui-followups`          | Where it lives after this branch                                 |
| ---------------------------------- | ---------------------------------------------------------------- |
| KPI overflow with 11-digit amounts | Net worth headline, Cash flow headline and its three figures     |
| Recent transactions card height    | Latest transactions widget (count and row height)                |
| Income/expense bar width at 2560px | `TrendChart` (unchanged by this plan, so it holds on both pages) |
| Phone legend wrapping              | `TrendChart` legend (unchanged)                                  |
| Changes to the shared `Money`      | Every figure in the four widgets, since all go through `Money`   |

## Steps

Write the tests in each commit first. Each commit passes `pnpm -F @mt/web exec tsc --noEmit && pnpm -F @mt/web test`.

0. **Rebase.** Wait for `fix/ui-followups` to merge. Then cut `feat/dashboard-grid` from `origin/staging` and read that branch's diff for `dashboard-view.tsx`, `charts.tsx` and `money.tsx`. Take baseline screenshots of `/dashboard` and `/analytics` at 375, 1280, 1920 and 2560, light and dark, with the review-env seed (`node .claude/skills/review-env/seed.mts <url>`, and again with `--extreme`).
1. **Figures and format.** Add `lib/dashboard-figures.ts`, `formatChangePercent` and their unit tests.
2. **Latest items.** Add `lib/latest-transactions.ts` and its unit tests.
3. **Move the Analytics cards.**
   - Create `cash-flow-table.tsx` and `analytics-cards.tsx`.
   - Split `SpendingRing` and `ChartSwatch` out of `SpendingStructure`.
   - Point `analytics.tsx` at the new file.
   - For now `DashboardView` imports the cards from the new file too, so the dashboard looks the same.
   - Check: the existing unit and e2e tests pass without edits, and the Analytics screenshots match the baseline.
4. **Widget shell.** Add `dashboard/widget-card.tsx` and its component test.
5. **Net worth widget** and its tests.
6. **Cash flow widget.** Add the widget, the `months` search parameter in the route, the `MonthNav` change and the tests.
7. **Expenses structure widget** and its tests.
8. **Latest transactions widget.** Add the widget, the extra loader calls and the tests.
9. **Grid.**
   - Add `dashboard-grid.tsx`.
   - Rewrite `dashboard-view.tsx`: the grid, the "no accounts" message, no KPI strip.
   - Update the `DashboardView` tests in `test/components.test.tsx`.
10. **e2e.** Rewrite `e2e/dashboard.spec.ts`, add `e2e/dashboard-layout.spec.ts`, and update `e2e/hide-amounts.spec.ts` and `e2e/a11y.spec.ts` (see Tests).
11. **Docs.** Update the DESIGN.md and PARITY.md text.
12. **Review.** Take after screenshots at the same widths and modes as step 0, with both seeds, and compare them with the demo shots (layout, not colour). Then run the full checks and open the PR into `staging` (`gh pr create --base staging`).

## Tests

### Unit (vitest, jsdom, `apps/web/test/`)

`test/dashboard-figures.test.ts`:

- `sumDecimals`: `['0.1', '0.2']` gives `'0.3'`, an empty list gives `'0'`, and 13-digit amounts lose no precision.
- `savingsRate`: income 5507.30 and net 5237.29 give 95.1. Income 0 gives `null`. Income 100 and net −50 give −50. A negative income gives `null`.
- `percentChange`: 260 against 130 gives 100. −30 against 914.5 gives −103.3. Previous 0 gives `null`. Previous negative: −50 against −100 gives 50 (it improved).
- `formatChangePercent`: 94.7 gives "+94.7%". −12 gives "−12%" with U+2212. 0 gives "0%".

`test/latest-transactions.test.ts`:

- Both legs of a transfer become one item, placed at the first leg.
- A single leg becomes an item with `from` or `to` only.
- `count` caps the items after merging (6 rows with one transfer and count 5 gives 5 items).
- Order is kept.

`test/components.test.tsx`, the `DashboardView` block, rewritten:

- **Four regions** named Net worth, Latest transactions, Cash flow and Expenses structure, in that DOM order.
- **Net worth:** "USD 1,484.50", "Change in March 2026" with "+USD 914.50", a "+160.4%" badge, and the table "Net worth at month end" with March first.
- **Cash flow figures:** Income "+USD 1,010.00", Expenses "−USD 95.50", Saved "90.5%". With income 0 the Saved figure is "—" and its accessible text includes "no income".
- **Cash flow table:** "Income and expenses by month" has one row per trend month, newest first, and no "Net worth at month end" column.
- **Cash flow empty:** every month at 0 shows "No income or expenses in the last 2 months." and no chart.
- **Expenses structure:** headline "USD 65.50". The "Spending by category" table has Food and "No category", a swatch per row, and "<0.1%" for a tiny share. The empty state "No spending this month." has no table.
- **Latest transactions:**
  - A row with a payee shows the payee, the category caption, two tag badges and "+1".
  - A transfer shows "Transfer" and "Wallet → Savings", with an accessible name containing "Wallet to Savings".
  - With `recent=[]` it shows "No transactions yet.".
- **No accounts:** "Add an account first to see your dashboard." appears, and there are no regions.
- **Hide amounts:** wrap the view in the Hide amounts provider with the hidden state. The whole view contains no `/[A-Z]{3}\s\d/`, the ring centre is masked, and the percentages are still there.

`test/hide-amounts.test.tsx`: no change. It still imports `trendTooltipFormatter` from `charts.tsx`.

`test/amount-output.test.ts` and `test/colour-rules.test.ts` must pass unchanged. They cover the new files on their own.

### e2e (Playwright)

Each test runs in under 10 seconds. Data goes in through `/api` (the `send` helper pattern from `a11y.spec.ts`), never through the forms.

**`e2e/dashboard.spec.ts`**, rewritten. Seeding:

- USD base currency, Wallet 1,000 and Savings 500.
- A payee "Corner shop" and the tag "household", set with `PUT /api/transactions/:id/payee` and `PUT /api/transactions/:id/tags`.
- Today: a 40 Food & drinks expense with that payee and tag, and a 300 income.
- The 1st of last month: a 25 expense.
- Today: a 100 transfer from Wallet to Savings (`POST /api/transfers`).

Tests:

1. **The four widgets show the month's figures.**
   - Net worth "USD 1,735.00".
   - Cash flow: Income "+USD 300.00", Expenses "−USD 40.00", Saved "86.7%", and a "vs previous month" badge.
   - The cash flow table has 6 body rows, and the 6M item has `data-state="on"`.
   - Expenses structure: total "USD 40.00", with Food & drinks at 100%.
   - Latest transactions: "Corner shop" with a "household" badge, and one "Transfer" row.
2. **12M and the month switcher.**
   - Clicking 12M gives a URL with `months=12`, 12 table rows, and the 12M item with `data-state="on"`.
   - "Previous month" keeps `months=12`, shows "No spending this month." and keeps Net worth at "USD 1,735.00".
   - A reload keeps 12M.
3. **Widget links.** "Open transactions" goes to `/transactions`, and "Open analytics" goes to `/analytics?month=…`.
4. **No accounts.** A user with a base currency and no accounts sees only "Add an account first to see your dashboard."

**`e2e/dashboard-layout.spec.ts`**, new. One seeded user is shared through `beforeAll`, as `hide-amounts.spec.ts` does. For each width, read the `[data-widget]` boxes and check the row and column of each widget:

- 320 and 375: 1 column, the four widgets stacked in order, and the page never scrolls sideways (`scrollWidth <= clientWidth`).
- 1280, 1920 and 2560: the places from "Decisions", at 6M and 12M. Cash flow is in the last column beside Expenses structure; the first-row cards have equal heights (±1px); at 12M Expenses structure keeps its own height. At 2560 the ring sits beside the table.
- Every Latest transactions title stays visible and at least 80px wide (or its full width) beside its tags, with one tag set per row and nothing scrolling sideways, at 320, 375, 768, 1280, 1920 and 2560. The seed has a 42-character tag and a row with five tags.
- 11- and 12-digit amounts stay in their boxes and nothing scrolls sideways at 320, 375, 1280, 1920 and 2560.

**`e2e/dashboard.spec.ts`** also checks that 6M/12M keeps the page's scroll position and the focus on the toggle (375×700, Space and arrow keys).

**`e2e/hide-amounts.spec.ts`**, updated:

- "the dashboard tables and the spending legend stay in place when amounts are hidden":
  - Expect 4 tables on the dashboard.
  - Keep comparing cells at 1280 and 375.
  - Also compare the box (x, y, width, height) of every `[data-widget]` and of every headline and figure, at 375, 1280 and 2560.
  - Move the "legend beside the table at 1920" check to `/analytics`: `SpendingCard` still has the legend list there.
- Add: at 1280 with amounts hidden, `#main` on the dashboard contains no `FIGURE`, the ring centre is masked, and the "vs previous month" percent is still shown.

**`e2e/a11y.spec.ts`**: the dashboard row keeps `expectMutedChartTicks` and `expectChartsOutOfTabOrder`. Add a dashboard check at 375 and 1280 in both colour schemes with amounts hidden (already in the matrix). No new violations are allowed.

**Manual or review-env:** use `seed.mts --extreme` (11-digit and negative amounts, long names) at 375, 1280, 1920 and 2560, light and dark. Nothing overflows its card, nothing scrolls sideways, and the Cash flow figures stay on one line each.

## Data and money

- **No schema, migration, API or `LedgerDO` change.** This branch only reads.
- Every amount stays a decimal string from the API. New arithmetic goes through big.js in `lib/dashboard-figures.ts`:
  - total spending = `sumDecimals(byCategory)`;
  - net worth change = month end − previous month end;
  - savings rate and percent change.
- A percent is turned into a JS number only after big.js has rounded it, and only for `formatPercent`.
- Chart plot values stay `Number(…)` for drawing only. Every figure a reader sees comes from the decimal string through `Money`.
- Transfers on Latest transactions show the outgoing leg in its own currency. No conversion is done in the browser.
- No request is added to the API. The dashboard calls the existing `/api/accounts`, `/api/tags` and `/api/payees`, as `/transactions` already does.

## Risks

- **Analytics changes by accident.** `charts.tsx` and the two moved cards are shared with Analytics.
  - Step 3 is a pure move and must leave the Analytics screenshots and tests unchanged.
  - The hide-amounts Analytics tooltip test covers `TrendChart`.
- **`MonthNav` on Budget and Analytics.** Its links now keep other search parameters. `budget.spec.ts` and the Analytics month switch in `hide-amounts.spec.ts` must pass. Click through both pages once by hand.
- **Merge conflicts with `fix/ui-followups`**, since both change `dashboard-view.tsx` and `charts.tsx`, and it also changes `Money`, which every widget uses. We avoid them by starting after it merges. If it is still open when this branch starts, stop and ask the lead.
- **Long amounts in narrow cards.** 11-digit amounts in a 1-column card at 375px. The `--extreme` seed check and the "no sideways scroll" e2e catch an overflow.
- **Things move on Hide amounts.** Headline lines, Badge positions or card heights could shift. The `[data-widget]` and figure box comparison in `hide-amounts.spec.ts` catches it at three widths.
- **Cash flow is tall at 12M.** Its table gets 12 rows. It spans two rows in the last column, and Expenses structure keeps its own height, so no card stretches to match. At 1920 Latest transactions shares the first row with Net worth and is about 130px taller than its rows; accepted.
- **The toggle needs JavaScript.** Without it, the dashboard renders with 6 months and the toggle does nothing. The no-script hide-amounts test only checks the heading, so it still passes.
- **A resized sidebar** changes the column count at a given window width. This is intended (container queries). The layout spec uses the default sidebar width.

## Acceptance

- [ ] Branched from `origin/staging` after `fix/ui-followups` merged. PR into `staging`.
- [ ] `/dashboard` shows Net worth, Latest transactions, Cash flow and Expenses structure as LayerCard regions, in that order, with no KPI strip. All four show; none can be turned off yet.
- [ ] The grid has 1, 2, 3 and 4 columns at content widths below 48rem, from 48rem, from 72rem and from 120rem (2 columns at a 1280px window), with the places from "Decisions" (checked by `dashboard-layout.spec.ts`).
- [ ] The period is one month, set by `MonthNav`.
- [ ] Cash flow shows net, Income, Expenses and Saved, the bar chart, and the "Income and expenses by month" table. It opens on 6M. 6M/12M changes the months, is kept in `?months=12`, and survives a month change and a reload.
- [ ] Expenses structure shows the total, a donut with the total in its centre, and a table with a swatch, share and amount per slice.
- [ ] Latest transactions shows initials avatars, tag badges, one row per transfer, amounts through `Money`, and a link to Transactions.
- [ ] Every chart has a table with the same figures. Charts are not Tab stops (`a11y.spec.ts`).
- [ ] With Hide amounts on, `#main` shows no figure, and no widget, figure or table cell moves at 375, 1280 or 2560 (`hide-amounts.spec.ts`).
- [ ] Analytics looks and behaves as before, except the accepted two-line Cash flow table from 25rem to 41.5rem (screenshots, `hide-amounts.spec.ts` tooltip test).
- [ ] Budget's month switch works as before.
- [ ] Only components from `components/ui` are used, no file in `components/ui` changed, and no new dependency was added to `package.json`.
- [ ] No palette classes, hex values or `dark:` colour classes (`colour-rules.test.ts`). No `formatMoney` outside `Money` (`amount-output.test.ts`).
- [ ] All money arithmetic uses big.js (review `lib/dashboard-figures.ts`). No `Number()` on an amount except chart plot values.
- [ ] `--extreme` seed at 375, 1280, 1920 and 2560, light and dark: no overflow and no sideways scroll.
- [ ] Every e2e test in the changed specs runs in under 10 seconds.
- [ ] DESIGN.md (Grids, Cards, Chart) and PARITY.md section 11 are updated.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test && pnpm -F @mt/web e2e` pass.
