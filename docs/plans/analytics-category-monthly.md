# Spending by category: previous-month comparison and Categories watchlist

| Branch                            | Cut from         | PR into   | Roadmap                                                                          |
| --------------------------------- | ---------------- | --------- | -------------------------------------------------------------------------------- |
| `feat/analytics-category-monthly` | `origin/develop` | `develop` | Phase 2.5 (`moneymatter-gap-roadmap.md`), task C4 (`moneymatter-demo-parity.md`) |

The roadmap still says `origin/staging` / `staging`; the current model is branches from `origin/develop` and PRs into `develop`.

## Goal

- **Expenses structure** compares each slice with the previous month: a "vs previous month" badge per row and one beside the headline total.
- **Categories watchlist** (new dashboard widget): a table with one row per watched category: its name, a sparkline of its last 6 months (no axes), this month's spending and the change against the previous month. Until user preferences (2.6) exist it watches the user's **top 5 root categories** by spending over those 6 months.
- Done when (C4): the figures equal the Analytics page for the same month; refunds and splits follow PARITY section 11 (net spending = expenses minus categorised income; income without a category is not a refund).

Reads only: no ledger write, no D1 migration. Money is TEXT decimals summed with big.js; strings `en` only. Use GLOSSARY terms: statistics, ref amount, base currency, split, excluded from statistics.

## Rules the code follows

- **Source rows:** `countedTransactions(db, userId, start, end)` (`lib/stats.ts`), unchanged. It already drops planned, trashed, transfer legs, excluded transactions and excluded accounts, expands splits into per-split rows with `allocateRefAmount` shares, and returns `refAmount` (base currency at the day's rate). No conversion happens in this feature; `currencyCode` is the user's base currency (`null` without one, as in the overview). During a running base-currency change the figures mix currencies exactly as the overview does.
- **Months** are UTC `YYYY-MM` with `monthBounds` (`@mt/shared`), like the overview.
- **Net per assigned category, then clamp, then roll up:** for each (month, category the row carries) sum expenses and subtract categorised income; income with `categoryId === null` is skipped. A category whose net for the month is not positive counts as 0. This is exactly the overview's `byCategory` rule, so the totals equal the Analytics page's.
- **Roll-up (watchlist only):** a category's monthly figure is its own clamped net plus that of every descendant (`ancestorIds` from `@mt/shared/category-tree`). With a chosen list, a row goes to its nearest chosen ancestor-or-self (a chosen child keeps its own spending; the chosen parent gets the rest) and rows under no chosen category are dropped. Without a list, rows go to their root category; uncategorised spending is never on the watchlist.
- **Empty months** are `"0"`, never missing: every series has exactly `months` points, oldest first, ending at `month`.
- **Change rule** (`spendingChange(current, previous)` in `apps/web/src/lib/dashboard-figures.ts`, on top of `percentChange`, big.js):
  - previous > 0: percent, one decimal, half up (`+12.5%`, `−100%` when nothing was spent this month);
  - previous = 0 and current > 0: `New`;
  - both 0: no badge; the cell shows "—" with sr-only "no spending in either month".
  - Spending is a cost: a rise is `danger` with ↗, a fall `success` with ↘. `ChangeBadge` (`components/dashboard/net-worth-widget.tsx`) gets `tone?: 'gain' | 'cost'` (default `gain`, today's behaviour) and accepts the `New` state (`outline` variant). The sign is always in the text.

## API contract

New file `apps/api/src/routes/spending-by-category.ts` (`spendingByCategoryRoute`, mounted in `apps/api/src/app.ts`), kept out of `routes/analytics.ts` so it does not collide with 2.4 (`feat/analytics-balance-history`). Pure logic in `apps/api/src/lib/category-spending.ts`.

Zod schemas in `packages/shared/src/category-spending.ts`, exported as the subpath `@mt/shared/category-spending` (as `./transfers` is, so the web bundle does not pull zod); `index.ts` re-exports the DTO types only. `monthsEndingAt(month, count)` moves to `packages/shared/src/budgets.ts` beside `monthBounds`.

```ts
spendingByCategoryQuery = z.object({ month: MONTH (default: current UTC month) });
categoryMonthlyQuery = z.object({
  month: MONTH (default: current UTC month),
  months: z.coerce.number().int().min(2).max(24).default(6),
  // "a,b,c": trimmed, empty parts dropped, de-duplicated, 1-20 ids; absent = top categories.
  categoryIds: z.string().optional().transform(...),
});

/** GET /api/analytics/spending-by-category?month= */
interface SpendingByCategoryDto {
  month: string;
  previousMonth: string;
  currencyCode: string | null;
  /** Decimal strings in the base currency; each equals the sum of its column below. */
  total: string;
  previousTotal: string;
  /** Assigned categories (not rolled up), positive in at least one of the two months. Largest `amount` first,
   *  then largest `previousAmount`; `null` (no category) sorts as any other row. */
  categories: { categoryId: string | null; amount: string; previousAmount: string }[];
}

/** GET /api/analytics/spending-by-category/monthly?month=&months=&categoryIds= */
interface CategoryMonthlyDto {
  months: string[]; // oldest first, ends at `month`
  currencyCode: string | null;
  /** `top`: no ids were sent, so the server chose the 5 root categories with the most spending in the window
   *  (ties by name); `chosen`: the ids sent, in their order. */
  selection: 'top' | 'chosen';
  categories: { categoryId: string; series: { month: string; amount: string }[] }[];
}
```

- `top` with no spending in the window returns `categories: []`. A `chosen` id that is unknown or another user's is dropped silently (a stale preference must not break the dashboard); a known one with no spending gets a zero series.
- 422 through `validate()` for a bad month, `months` out of range or more than 20 ids. 401 without a session, as every route.
- **Seam for 2.6:** the web passes `categoryIds` from `preferences.watchlistCategoryIds` when that exists; nothing in the API changes. Until then it sends none.

## Steps (one commit each)

1. **Shared contract.** `packages/shared/src/category-spending.ts` (schemas, DTO types), subpath in `packages/shared/package.json`, type re-exports in `index.ts`, `monthsEndingAt` in `budgets.ts`. Tests `packages/shared/test/category-spending.test.ts` and `budgets.test.ts`.
2. **Pure aggregation.** `apps/api/src/lib/category-spending.ts`: `netByCategory(rows)` (one month, clamped, `Map<string | null, Big>`), `monthlyNet(rows, months)`, `rollUp(net, categories, chosen?)`, `topRoots(netByMonth, categories, n)`. Tests `apps/api/test/category-spending.test.ts`.
3. **Overview uses the same function.** In `routes/analytics.ts` the `byCategory` loop becomes `netByCategory(rows of month)` and the private `monthsEndingAt` is imported from `@mt/shared`. Behaviour unchanged (the existing `analytics` tests stay green). Small, isolated hunks; rebase over 2.4 if it lands first.
4. **Routes.** `apps/api/src/routes/spending-by-category.ts` with both GETs; one `countedTransactions` call per request (the window, or the two months), plus the user's categories and base currency. Mount in `app.ts`. Tests `apps/api/test/spending-by-category.test.ts`.
5. **Expenses structure comparison.** `apps/web/src/server/api.ts`: `getSpendingByCategoryFn`, `getCategoryMonthlyFn`. Dashboard loader (`routes/_app/dashboard.tsx`) loads both; a failure gives `null` (as `budget`), never a failed page. `spendingChange` + `ChangeBadge` tone. `ExpensesStructureWidget` takes `comparison: SpendingByCategoryDto | null`: slices still come from `overview.byCategory` (same source as Analytics), each row looks up `previousAmount` by `categoryId`, "Other" sums the previous amounts of its categories, and the headline badge compares the total with `previousTotal`. New column "vs last month" (`w-20`, right-aligned) between Share and Spent; in the <21rem list layout it sits on the second line before the amount. With `comparison === null` the column and badge are absent. Tests: `apps/web/test/dashboard-figures.test.ts`.
6. **Categories watchlist widget.** `Sparkline` in `components/charts.tsx`: shadcn `ChartContainer` + `LineChart`, `h-8 w-24`, one `Line` in `var(--chart-1)` (reaches 3:1), `type="linear"`, no dots, axes, grid or legend, Y from 0 to the row's own max, `accessibilityLayer={false}`, `role="img"`, `aria-label="{name}, last 6 months"`, a tooltip with a `Money` `formatter` (`test/amount-output.test.ts`), plus an sr-only list of the months' amounts through `Money`. `components/dashboard/categories-watchlist-widget.tsx`: `WidgetCard id="categories-watchlist" title="Categories watchlist"`, caption "Top categories, last 6 months" (`top`) or "Watched categories, last 6 months" (`chosen`), action `WidgetLink` "Open analytics" with the month. Table columns: Category (name via `categoryName`, truncated with `title`), Trend (sparkline), This month (`Money`, `AMOUNT_COLUMN`), Change (`ChangeBadge tone="cost"` from the last two points). Below a 21rem table: name and badge on line 1, sparkline and amount on line 2. Add `'categories-watchlist'` to `DashboardWidgetId` and `DASHBOARD_LAYOUT` right after `expenses-structure` (the designer settles the per-column `place` strings and the grid comment; keep `e2e/dashboard-layout.spec.ts` green). Empty: `WidgetEmpty` "No spending in the last 6 months." with link "Add one on Transactions". Error (`null`): "The watchlist could not be loaded." The sparkline stays drawn while amounts are hidden (it carries only a shape, like the percent badge); amounts and tooltip values mask through `Money`.
7. **Docs.** `DESIGN.md`: the change rule and `tone="cost"`, the Sparkline under Chart (and its Chart Text Rule exception, modelled on the Recurring strip), the watchlist in the widget list and grid paragraph. `docs/cloudflare-port/PARITY.md` section 11: watchlist row to Done (top 5 until preferences), the "period-over-period comparisons" note, and the endpoints. `GLOSSARY.md` (Reporting): **Net spending** (a category's expenses minus its categorised income in a month, never below 0) and **Watched categories**.

## Tests

Seams, highest first: the HTTP API (`SELF.fetch` through `apps/api/test/helpers.ts` clients) for every money figure; the pure `lib/category-spending.ts` for the edge cases; `dashboard-figures.ts` for the change rule; Playwright for the widgets.

- **Unit, `packages/shared`:** `categoryIds` parsing (spaces, empties, duplicates, 21 ids rejected); `months` bounds and defaults; `monthsEndingAt` across a year boundary.
- **Unit, `apps/api/test/category-spending.test.ts`:** sums of decimal strings without float drift (`0.1 + 0.2` → `"0.3"`); categorised income nets, uncategorised income does not; an over-refunded category clamps to 0 and does not reduce its parent; three-level roll-up to the root; chosen parent and chosen child split correctly; rows under no chosen category dropped; empty months are `"0"` and every series has `months` points; top 5 by window total, ties by name, uncategorised excluded.
- **API, `apps/api/test/spending-by-category.test.ts`:**
  - Equality with Analytics: for the same month, `categories` filtered to `amount > 0` equals `overview.byCategory` row for row, `total` equals their sum, and `previousTotal` equals the sum of `overview(month − 1).byCategory`.
  - Monthly with every root chosen: each month's sum equals that month's `overview.byCategory` sum minus the uncategorised row.
  - Currencies: a EUR account under base USD counts its `refAmount`, not `amount`; a split across a parent's two children counts each share, and they roll up to the parent.
  - Planned, trashed, transfers, excluded transactions and excluded accounts never count.
  - An empty window: `top` gives `[]`; `chosen` gives zero series. A month with no previous spending gives `previousAmount: "0"`.
  - Stale and foreign ids are dropped; another user's data never shows; 422 on bad queries; 401 without a session.
- **Unit, web (`apps/web/test/dashboard-figures.test.ts`):** `spendingChange` for rise, fall, −100%, New, both zero; `colour-rules` and `amount-output` stay green.
- **E2E, `apps/web/e2e/category-spending.spec.ts`** (own file; port via the `dev-port` skill): seed by API (`e2e/api.ts`) two months with a category that grew, one that fell and one new this month.
  - Expenses structure shows the per-row badges (`+…%` danger, `−…%` success, `New`) and the headline badge; Hide amounts masks the amounts and keeps the badges.
  - Watchlist lists the top categories with this month's amount and change, each sparkline is an `img` named "{name}, last 6 months" and not a Tab stop; a user with an account and no spending sees the empty state; the "Open analytics" link keeps the month.
  - Both widgets at 375 and 1280, light and dark, with axe, and no sideways scroll.

## Assumptions to confirm

| #   | Assumption                                                                                                                                                                                                                                                                                                                                                     | Door    | Confidence  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------- |
| 1   | The donut keeps today's slices (assigned category, as on Analytics) and is not rolled up to root categories as upstream does; roll-up is for the watchlist only. **Decided:** clamp each category at zero first, then add children into parents; the donut keeps one slice per category as on Analytics; only the Watchlist rolls up.                          | two-way | medium-high |
| 2   | Net, then clamp at the assigned category, then roll up (upstream clamps at the group). This keeps the totals equal to Analytics. **Decided:** see 1.                                                                                                                                                                                                           | two-way | medium      |
| 3   | Zero previous month shows `New`; both zero show "—"; nothing spent this month shows `−100%` (demo-parity A2's recommendation; A2 is not done yet). (auto-accepted)                                                                                                                                                                                             | two-way | medium      |
| 4   | A spending rise is red (`tone="cost"`), a fall green. (auto-accepted)                                                                                                                                                                                                                                                                                          | two-way | high        |
| 5   | Default watchlist without preferences: top 5 root categories by spending over the 6 months, chosen by the server (`selection: 'top'`). (auto-accepted)                                                                                                                                                                                                         | two-way | medium      |
| 6   | The watchlist window is fixed at 6 months and does not follow Cash flow's 6M/12M toggle. (auto-accepted)                                                                                                                                                                                                                                                       | two-way | medium-high |
| 7   | Sparklines take a Chart Text Rule exception like the Recurring strip (tooltip + sr-only month list; the row prints this month and the change). Needs the designer's sign-off in DESIGN.md. **Decided:** sparkline exception like the Recurring strip (tooltip + screen-reader-only list, this month and the change printed in the row), recorded in DESIGN.md. | two-way | medium-low  |
| 8   | Unknown or foreign `categoryIds` are dropped silently, not a 404. (auto-accepted)                                                                                                                                                                                                                                                                              | two-way | medium      |
| 9   | Sparklines stay drawn while amounts are hidden. **Decided:** sparklines stay visible when Hide amounts is on.                                                                                                                                                                                                                                                  | two-way | medium-low  |
| 10  | The small refactor of `routes/analytics.ts` (step 3) is worth its merge risk with 2.4, so equality holds by construction. (auto-accepted)                                                                                                                                                                                                                      | two-way | medium      |

## Deviations while building

- The watchlist's list layout starts below a 34rem table, not 21rem: its four columns and the 11rem amount column do not fit a narrower table.
- Expenses structure with the "vs last month" comparison column shown switches to its two-line list below a 34rem table (21rem when the comparison could not be loaded): four fixed columns left a category name about 60px at 1280px. In the two-line list the second column is a fixed 10rem in both widgets (the amount's box), not `auto`, so hiding amounts does not move the names. Recorded in `DESIGN.md`.
