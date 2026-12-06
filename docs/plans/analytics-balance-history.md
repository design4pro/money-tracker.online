# Balance history endpoint and the Balance trend widget

| Branch                           | Cut from                   | PR into   | Roadmap                                                                                  |
| -------------------------------- | -------------------------- | --------- | ---------------------------------------------------------------------------------------- |
| `feat/analytics-balance-history` | `origin/develop` (880731d) | `develop` | Phase 2.4 (`moneymatter-gap-roadmap.md`); task C3 with A1 (`moneymatter-demo-parity.md`) |

The roadmap still says "branch from `origin/staging`, PR into `staging`"; that is outdated. Branches come from
`origin/develop` and PRs go into `develop`.

## Goal

The user sees how their money moved day by day in the dashboard month, for all accounts or for one: a "Balance
trend" widget with today's (or the month end's) balance, the change since the previous month end as an amount and a
percent badge, an area chart and a table with the same figures. Its "today" figure is the same net worth the Net worth
widget shows, because both read one definition (A1).

## A1 finding: does not hold today

`GET /analytics/overview` reports `netWorth` as the sum of `accounts.ref_current_balance` (own funds), while
`netWorthTrend` reads the `balances` table at each month's last day (`lib/net-worth.ts` `netWorthAt`). Both use the
accounts counted in statistics, and `ref_current_balance` equals the latest `balances` row (both are the initial
balance plus every real transaction's ref amount; `revalue` and `rebuildBalances` keep them together). They differ
when:

1. **A real transaction is dated after today.** The API accepts any `time`; it moves `ref_current_balance` at once,
   but the balance history only on its day. The current month's trend point (its last day) counts those dated later
   this month, `netWorth` counts all of them. This is the one real divergence.
2. The balance history is stale after a failed `rebuildBalances` batch (healed by the next write; derived data).
3. A base currency change is running (ADR-0004): both mix currencies the same way per account; no extra difference.

No test covers case 1 (`api.test.ts` "reports the net worth at the end of each trend month" only uses past dates).
Step 1 aligns the definitions before anything else is built on them.

**Net worth today** (new GLOSSARY term): the sum of the own funds of the accounts counted in statistics, each at its
balance at the end of today (UTC) in the balance history: the latest `balances` row on or before today, else the
initial balance once the account exists. A real transaction dated in the future counts from its day. An account's own
balance (sidebar, Accounts) still includes it; that is the one allowed difference.

## API contract

`GET /analytics/balance-history?from=YYYY-MM-DD&to=YYYY-MM-DD&accountId=<id>`, read-only (no `LedgerDO`, no
migration: the `balances` primary key `(account_id, date)` serves the reads).

- `from`, `to`: real calendar days (UTC). Defaults: `to` = today, `from` = first day of `to`'s month. `from <= to`,
  at most 366 days. A `to` after today is capped at today (the response says the effective `to`); a `from` after today
  gives no points. 422 `validation_error` otherwise.
- `accountId`: absent = all accounts counted in statistics. Present = that one account of the user, even when it is
  excluded from statistics; another user's or a missing id answers 404 `{ error: 'NotFoundError' }`.

Schema in `packages/shared/src/balance-history.ts`, exported as the subpath `@mt/shared/balance-history` (zod stays
out of the web bundle, as `@mt/shared/transfers`); `index.ts` re-exports the types only.

```ts
export const balanceHistoryQuery: z.ZodType<{ from?: string; to?: string; accountId?: string }>;
export interface BalanceHistoryDto {
  from: string; // effective, YYYY-MM-DD
  to: string; // effective, capped at today
  accountId: string | null;
  currencyCode: string | null; // base currency
  opening: string; // balance at the end of the day before `from`: the previous period's close
  points: { date: string; balance: string }[]; // every day from..to, oldest first; [] when from > today
  closing: string; // last point's balance; equals `opening` when there are no points
  change: string; // closing − opening, big.js
}
```

**How figures are made.** Amounts are TEXT decimals summed with big.js; nothing goes through a JS number on the API.

- `balances` rows are already in the base currency (each transaction's ref amount at its day's rate, ADR-0002), so
  the read converts nothing. A single account is shown in the base currency too, never its own currency.
- Carry forward: each account contributes on day D its latest `balances` row on or before D, else its
  `ref_initial_balance` from its `created_at` day, else nothing. Gaps (days without transactions) repeat the last
  figure; a day on which no account counts is `"0"`.
- `includeCreditLimitInStats` subtracts the current credit limit (own funds, `ownFundsBalance`) on every day, for the
  total and for one account.
- One linear sweep per account (rows sorted by date), not `netWorthAt` per day, which is O(days × rows). Load only
  rows with `date <= to`; the opening uses the latest row before `from`.

## Steps (one commit each)

1. **Align net worth today (A1).** `apps/api/src/lib/net-worth.ts`: add `dailyNetWorth(accounts, balances, from,
   to, subtract)` (the sweep, returns `opening` and daily totals) and build `netWorthAt` on it. `routes/analytics.ts`:
   `netWorth` = `dailyNetWorth` at today; a month end after today reads today, so the current month's trend point
   equals `netWorth`. Update the `OverviewDto.netWorth` doc comment, add "Net worth" to `GLOSSARY.md`, and record
   the finding above in the PR. Kept to these few lines so the 2.5 branch (`byCategory`) merges cleanly.
2. **Contract.** `packages/shared/src/balance-history.ts` (query schema, DTO), `package.json` `exports`, type
   re-export in `index.ts`.
3. **Endpoint.** New `apps/api/src/routes/balance-history.ts` (`balanceHistoryRoute`, its own file to avoid
   conflicts with 2.5 in `analytics.ts`), mounted in `app.ts`. Settings, accounts, ownership check and the two
   `balances` reads in one `Promise.all`.
4. **Web data.** `apps/web/src/server/api.ts` `getBalanceHistoryFn`; `routes/_app/dashboard.tsx` search param
   `account` (validated as a non-empty string, in `loaderDeps`), fetched with the month's `from`/`to`; a failed call
   gives `null`. `apps/web/src/lib/balance-trend.ts`: `changeDays(dto)` (the opening plus each day whose balance
   differs from the day before, compared with big.js, newest first) and the caption text.
5. **Widget.** `components/dashboard/balance-trend-widget.tsx` and `BalanceAreaChart` in `components/charts.tsx`;
   `balance-trend` in `DashboardWidgetId` and `DASHBOARD_LAYOUT`; DESIGN.md Chart gets a "Balance trend" entry.
6. **E2E and docs.** `apps/web/e2e/balance-trend.spec.ts`; dashboard in `e2e/a11y.spec.ts`; PARITY.md rows "Balance history",
   "Dashboard widgets" and "Cash flow, money flow, net worth over time" updated.

## Widget

- `WidgetCard id="balance-trend" title="Balance trend"`; action slot: a shadcn `Select` (`size="sm"`,
  `aria-label="Account"`) with "All accounts" then the active accounts by name (plus the chosen one if archived); a
  long name ends in "…". Choosing navigates with `account` in the URL (removed for "All accounts").
- Headline as on Net worth: caption "Today" in the current month, else "End of {Month Year}"; the closing through
  `Money` (`text-3xl`, fit box). Under it "Since {formatDate(day before from)}" with `ChangeBadge`
  (`percentChange(closing, opening)`, none when the opening is 0) and the change as a signed `Money`.
- Chart: shadcn Area Chart with a vertical gradient fill in `chart-1` (a balance is not gain or loss), 12rem, no Y
  axis (avoids the open DS2/DS4 tick questions), horizontal grid, X ticks `formatDayMonth`, one per day,
  `equidistantPreserveStart`; dots when there is one point; tooltip date + `Money` from the decimal string;
  `role="img"`, `aria-label="Balance by day chart"`, `accessibilityLayer={false}`.
- Table (Chart Text Rule): "Day" / "Balance" from `changeDays`, newest first, `table-fixed`, the same two-line phone
  layout as Net worth. Every drawn figure is in it, since carried days repeat a listed figure. Over 6 rows, the rest
  sit in a `Collapsible` ("Show {n} earlier days").
- Empty (`WidgetEmpty`): no points, or the opening and every point are 0: "No balance history for {Month Year}." with
  "Add a transaction" to `/transactions`. Error (`null`): "The balance trend could not be loaded." with the select
  still there to go back to "All accounts".
- Place: the last row, full width at 2, 3 and 4 columns, `self-start`; the designer may move it.

## Tests

- **Unit, API** (`apps/api/test/net-worth.test.ts`): `dailyNetWorth` carries a balance over a gap; counts an account
  from `created_at` or from its first row if earlier; takes the opening from the row before `from`; equals
  `netWorthAt` on every day of a fixture; subtracts limits; sums exactly ("0.1" + "0.2" = "0.3"); an empty history
  gives initial balances.
- **Unit, shared** (`packages/shared/test/balance-history.test.ts`): rejects `2026-02-30`, `from > to`, 367 days, an
  empty `accountId`; accepts no params.
- **API** (new `apps/api/test/balance-history.test.ts`): A1, `closing` (default range) equals overview `netWorth`
  and the current trend point, with a real transaction dated next month present; planned and trashed rows ignored; an
  excluded account outside the total but readable alone; a EUR account in a USD base sums ref amounts; an empty
  month gives a flat line and change "0"; limits on; `to` capped at today; `from` after today gives `[]`; bob gets
  404 for alice's account and only his own total; 422 cases.
- **Unit, web**: `changeDays` (ties, negative balances, one point); widget render (headline, badge, table, empty and
  error states, Hide amounts masks every amount but the percent).
- **E2E** (`balance-trend.spec.ts`, via the `dev-port` skill): seeded account and transactions show the widget with
  "Today" equal to Net worth's figure; picking an account updates the URL and the figures; a zero-balance account
  shows the empty state; axe at 375 and 1280, light and dark; nothing in the chart takes Tab focus.

## Assumptions (decided)

| #   | Assumption                                                                                                   | Door    | Decision                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------- |
| 1   | Net worth today = balance history at end of today (UTC); future-dated real transactions count from their day | two-way | Decided by the user: "Balance at end of today (Recommended)". Sidebar balances still include them |
| 2   | Per-account series in the base currency, not the account's own currency                                      | two-way | Accepted as recommended (auto-accepted)                                                           |
| 3   | "All accounts" = counted in statistics; one excluded account can still be chosen alone                       | two-way | Decided by the user: "Counted in stats (Recommended)"                                             |
| 4   | The credit-limit setting applies to the total and to one account                                             | two-way | Accepted as recommended (auto-accepted)                                                           |
| 5   | The widget follows the dashboard month (no own range toggle); the API takes any range up to 366 days         | two-way | Accepted as recommended (auto-accepted)                                                           |
| 6   | "Previous period" = balance at the end of the day before `from` (upstream `balance-trend.vue`)               | two-way | Accepted as recommended (auto-accepted)                                                           |
| 7   | The chosen account lives in the URL (`account`), so changing it reruns the dashboard loader                  | two-way | Accepted as recommended (auto-accepted)                                                           |
| 8   | The table lists change days (first 6, rest in a Collapsible); designer confirms it meets the Chart Text Rule | two-way | Accepted as recommended (auto-accepted); recorded in DESIGN.md, Chart ("Balance trend")           |
| 9   | No Y axis; placement in the last full-width row                                                              | two-way | Accepted as recommended (auto-accepted); recorded in DESIGN.md, Chart and the grid table          |

**Out of scope:** upstream's daily revaluation of foreign-currency history (`foreign-currency-balance-history.md`;
our history keeps each day's rate, as `ref_current_balance` does, so A1 is unaffected; a PARITY row records it),
balance types (portfolios, vehicles, loans), planned-payment projection, spike detection, the Net worth history page
(F3, which will reuse `dailyNetWorth`).
