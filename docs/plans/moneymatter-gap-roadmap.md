# Plan: closing the gap with MoneyMatter (features, landing page, dashboard)

## Context

The owner wants the MoneyMatter features (https://github.com/letehaha/moneymatter, snapshot in `legacy/moneymatter`) in money-tracker.online as **new Cloudflare-native code**, in a Cloudflare look (Kumo UI) built **only from shadcn/ui components and shadcn charts**, while keeping orange, Sora and Inter.
Audit as of 2026-12-03 on `origin/staging` (cf260ab, after PR #62).

## Ground rules (they go into every brief)

1. **Upstream = behaviour spec, not code.** The porter describes behaviour (rules, edge cases, upstream tests as acceptance criteria). The implementer writes new code for Workers/D1/DO. No Vue, Express, Sequelize, BullMQ or Redis code is copied. Ported logic (formulas, rules) keeps the AGPL notice in `NOTICE.md`.
2. **Cloudflare mapping:**

   | Upstream             | Ours                                         |
   | -------------------- | -------------------------------------------- |
   | Postgres + Sequelize | D1 + Drizzle                                 |
   | ledger writes        | per-user `LedgerDO`                          |
   | BullMQ / crons       | Cron Triggers, Queues for large jobs         |
   | Redis                | KV or DO state                               |
   | S3 / files           | R2                                           |
   | SSE                  | DO with WebSocket Hibernation                |
   | email                | Cloudflare Email / Resend                    |
   | AI                   | Workers AI + AI Gateway                      |
   | MCP                  | Agents SDK `McpAgent` + OAuth on Better Auth |
   | Stripe               | Polar webhooks in a Worker                   |
   | Loki                 | Workers Logs + Sentry                        |

   Money: TEXT decimals + big.js.

3. **UI: shadcn only.**
   - Components from `apps/web/src/components/ui` (and `apps/site/src/components/ui`), added with `pnpm dlx shadcn@latest add`.
   - Charts only through shadcn `Chart` (`ChartContainer`/`ChartTooltip`/`ChartLegend` + Recharts), following the shadcn gallery patterns.
   - No other UI, chart or drag-and-drop libraries (Kumo, ECharts, dnd-kit are out).
   - Every chart has a table or list with the same figures (DESIGN.md).
4. **Kumo style on shadcn (decision D1).**
   - Take from Kumo: surface layering by tone, 1px ring + `shadow-xs` instead of a border, a card with a header strip (LayerCard), zebra tables, Sidebar `inset`, grid presets, 100ms transitions, 36px controls on desktop and 44px on touch, 14px base.
   - Keep ours: Sora/Inter and the 3px focus ring.
   - Colours as in section 5. `@cloudflare/kumo` is not a dependency.
5. **Kumo colours (https://kumo-ui.com/colors/, /charts/colors/; MIT, notice in `NOTICE.md`).** We take Kumo's whole semantic token system with orange as the brand. Values come from `@cloudflare/kumo` `dist/styles/theme-kumo.css`, light / dark through `light-dark()`.
   - **Names:** semantic by role, not by hue. Our `--mt-*` in `apps/web/src/styles.css:29-57` become the Kumo set: `canvas, base, elevated, recessed, tint, contrast, control, fill, fill-hover, interact, overlay, hairline, line`, `brand, brand-hover`, `info|success|warning|danger` + `-tint`, text `default, strong, subtle, inactive, placeholder, link, brand, success, danger, warning, info`. The shadcn variables (`--background`, `--card`, `--primary`, `--muted`, `--border`, `--ring`, `--destructive`, `--chart-*`, `--sidebar-*`) point at them. The same file goes to `apps/site`.
   - **Surfaces and text:** Kumo's neutral greys replace the warm ones.
     - Surfaces: canvas oklch(98.75% 0 0) / oklch(10% 0 0); base #fff / oklch(17% 0 0); elevated 98% / 12%; recessed 96% / 15%; tint 97% / 26.9%.
     - Lines: hairline 93.5% / 26.9%; line oklch(14.5% 0 0 / .1) / 32%.
     - Text: default neutral-900 / neutral-100; subtle neutral-500 / neutral-400.
     - This requires changing `PRODUCT.md:39` ("warm neutral surfaces" becomes "Kumo neutral surfaces").
   - **Brand = orange instead of Kumo's blue:**
     - `brand` = Cloudflare orange `#f6821f` in both modes (Kumo's `text-kumo-brand`); `brand-hover` = `color-mix(in oklch, #f6821f, black 10%)`.
     - Text on orange stays dark (`#1d0f03`), because white on #f6821f fails AA.
     - Orange text on a light background uses a darker step (about `#b04a00`, AA 4.5:1).
     - Orange is only for the primary action and the brand (DESIGN.md: "orange is for actions, never decoration").
   - **Links and focus:**
     - Link = Kumo blue-800 / blue-400.
     - Focus ring stays blue and 3px (accessibility deviation, marked in the files). Kumo's neutral 1.5px focus is too weak.
   - **Statuses:**
     - Solids: success emerald-600 / emerald-400, danger red-500 / red-600, warning oklch(73.9% 0.177 58.2) / oklch(64.5% 0.168 50), info blue-500.
     - Each has a `-tint` for the background of Badge and Alert.
     - Status text uses the `text-*` tokens (emerald-800, red-700) for AA.
     - The money sign is still always shown with a "+/−" sign, not by colour alone.
   - **Charts (shadcn Chart `--chart-*`):**
     - Categorical, in order: `#4290F0, #F5B647, #E8649D, #8D58EE, #50C3B6, #D37536`. The 7th series onwards goes to "other" `#CBCBCB` (as now: grouping instead of reusing colours, so a category never shares a colour).
     - Semantic for polarity: income/positive `#00A63E`, expenses/over limit `#FC574A`, warning `#F8A054`, neutral `#B9D6FF`, disabled `#CBCBCB`, skeleton `#DDDDDD`. Cash flow, budget, credit utilization and the recurring "due" state use these.
     - Sequential, 5 steps `#E1EAF4 → #03254F`, for future heatmaps (spending by day). In dark mode the order is reversed.
     - The designer checks 3:1 contrast of the chart colours against `base` in both modes and records any dark-mode adjustments in DESIGN.md.
   - **Rule (as Kumo's lint):** no raw Tailwind colours (`bg-blue-500`, `text-red-600`…) and no `dark:` for colours in components, only semantic tokens. The verifier greps for this on every UI PR.

## Findings

- **PARITY.md** was corrected in the audit of 2026-12-03 and matches `origin/staging` after PR #62. Done on staging:
  - email verification and password reset;
  - account edit/delete/balance adjustment;
  - moving a transaction to another account, filters, bulk API, purge cron;
  - transfer form;
  - transfer editing and permanent delete of a trashed transfer;
  - category edit/nesting/delete with reassignment/default set.
- **Left to port:**
  - P0: planned and exclude-from-stats toggles in the form, bulk exclude/note in the UI, totals summary, credit limit and account summaries in the UI, a full base-currency lock.
  - P1: Google/GitHub OAuth (code done, needs the owner's app keys), dashboard data APIs (including `GET /analytics/balance-history`), user settings, recurring periods, linking and unlinking transactions as a transfer.
  - P2: passkeys, recurring types, tag reminders, attachments, templates, automations, groups, refunds, trackers, loans, goal/budget extensions, analytics pages, OFX/YNAB import, notifications, MCP, Polar, Sentry/PostHog.
  - P3: demo, vehicles, sharing, i18n, AI.
- **Landing page:** about 4/14 upstream sections, partial. Upstream landing source is not in `legacy/`, so we write our own copy and screenshots. Drop: the bank sections. Hold: pricing (Polar), testimonials (PRODUCT.md), automation (missing feature).
- **App vs demo:** sidebar with 11 flat items (demo: 5 + accounts in groups); dashboard is 3 fixed blocks (demo: a widget grid + Customize); half of the widgets lack API data.
- **shadcn today:**
  - in `apps/web/ui`: alert, badge, button, card, chart, checkbox, command, dialog, dropdown-menu, field, input, label, native-select, progress, separator, sheet, sidebar, skeleton, table, tooltip;
  - charts in `components/charts.tsx` already use shadcn Chart (PieChart, BarChart).

## Upstream widget → shadcn components

| Widget                            | shadcn                                                                                                                 | API data                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Balance trend                     | Chart: Area Chart (gradient) + `select` for the account + Badge with the delta                                         | **new** `GET /analytics/balance-history`              |
| Latest transactions               | Table + Badge (tags) + Avatar (payee initials)                                                                         | exists (`GET /transactions`)                          |
| Cash flow                         | Chart: Bar Chart Multiple (income/expenses) + Progress (spending share) + figures in a list, savings rate in the table | exists (`trend`)                                      |
| Expenses structure                | Chart: Pie Chart Donut with Text + Table with the vs-previous-month comparison                                         | **new** previous period in `spending-by-category`     |
| Categories watchlist              | Table with a mini Line Chart (sparkline, no axes) in a row                                                             | **new** `/spending-by-category/monthly` + preferences |
| Credit utilization                | Progress + Table                                                                                                       | `creditLimit` added to `AccountDto`                   |
| Recurring payments (next 30 days) | Chart: Bar Chart (days) + list/Table + Badge "due"                                                                     | exists (`/recurring` + `lib/upcoming.ts`)             |
| Budget, Goals                     | Progress + Table                                                                                                       | exist                                                 |
| FIRE progress                     | Chart: Radial Chart with Text + list                                                                                   | **new** preferences (FIRE) + net worth history        |
| Average tax rate                  | Bar Chart + ReferenceLine (average)                                                                                    | needs tax categories in preferences (optional)        |
| Customize                         | Sheet + Switch/Checkbox list + move up/down buttons (DropdownMenu), no DnD                                             | **new** preferences (layout)                          |

shadcn components to add (web): `select`, `switch`, `tabs`, `collapsible` (account groups), `popover` + `calendar` (date range), `toggle-group` (period), `avatar`, `scroll-area`, `sonner`. Site: `accordion` (FAQ), `badge`, `card`.

## Phases (each item = its own branch from origin/staging, PR into staging)

### Phase 0 — documentation (small fix)

- `chore/parity-refresh`: PARITY.md updated with the audit, the Cloudflare mapping from the ground rules, and new rows (user settings, dashboard widgets, demo).

### Phase 1 — Kumo foundation, shell and dashboard (UI change: planner → designer shape → implementer → designer polish → tester → verifier + ui-critic → deployer)

0. `feat/kumo-foundation`:
   - DESIGN.md/PRODUCT.md first (rules from ground rules 4 and 5, colour token table, chart palettes);
   - colours: rename `--mt-*` to the Kumo semantic set, map shadcn variables to it, replace `--mt-chart-1..7` with the Kumo categorical palette + semantic chart tokens, remove raw colours from components;
   - then tokens in `apps/web/src/styles.css` and variants in `components/ui/{card,button,input,table,sidebar}.tsx` (a Card with a header; keep the marked accessibility deviations);
   - add the shadcn components from the list above;
   - ui-critic on all screens.
1. `feat/sidebar-accounts-tree`: Sidebar `inset`; 5 items (Dashboard, Accounts, Transactions, Planning, Analytics); Categories, Tags, Payees and Import go to Settings; accounts in `SidebarGroup` + `collapsible` by `category` with a total per group.
2. `feat/dashboard-grid`: rebuild `dashboard-view.tsx` + `charts.tsx` into a grid of LayerCard widgets (`grid-cols-1 md:grid-cols-2 xl:grid-cols-3`), period switcher (`toggle-group`/MonthNav). Widgets with ready data: Cash flow, Expenses structure, Latest transactions.
3. `feat/dashboard-cheap-widgets`: Recurring next 30 days, Budget, Goals, Credit utilization (+`creditLimit` in `packages/shared/src/index.ts`).

### Phase 2 — dashboard data (Feature; implementer `model: opus`, big.js, reuse `countedTransactions` from `apps/api/src/lib/stats.ts`)

4. `feat/analytics-balance-history`: endpoint on top of the `balances` table (D1) → Balance trend widget.
5. `feat/analytics-category-monthly`: by category with the previous period + monthly series → donut comparison and Watchlist.
6. `feat/user-preferences`: D1 migration (JSON in `user_settings`) + `GET/PATCH /settings/preferences` with a zod schema in `@mt/shared`.
7. `feat/dashboard-customize`: Sheet with the widget list, on/off, order; saved in preferences.
8. `feat/fire-widget` (FIRE formulas as a spec from `frontend/src/composable/fire/*`, new code, AGPL notice). Tax rate only on the owner's request.

### Phase 3 — landing page (`apps/site`, Astro + React islands with shadcn; Kumo tokens shared with the web app)

9. `feat/site-hero-footer`: hero (Try free / Open the app), final CTA, footer with columns.
10. `feat/site-features`: "Everything you own and owe", "See where it goes" with real screenshots from Phase 1.
11. `feat/site-ai-oss-faq`: MCP, open source (repo stats at build time), FAQ (`accordion`).
12. `feat/demo-mode`: `POST /demo` → Better Auth user flagged as demo, seed through `LedgerDO`, removal after 4 h via a DO alarm, MCP/sharing/billing blocked → "Click around a real account" section + "View live demo" button.
13. Pricing after Polar; testimonials after real reviews exist.

### Phase 4 — remaining features (Port: porter (behaviour spec) → planner → implementer → tester → verifier [+ designer/ui-critic for UI] → deployer)

- **P0:**
  - form toggles, bulk exclude/note, totals summary;
  - credit limit and account summaries;
  - base-currency lock.
- **P1:**
  - Google/GitHub OAuth (code done, needs the owner's app keys);
  - recurring periods;
  - link/unlink transactions as a transfer (opus, LedgerDO).
- **P2, with Cloudflare mapping:**
  - passkeys (Better Auth plugin);
  - attachments (R2 + Cron sweep);
  - large import (Queues + R2);
  - notifications (DO + WebSocket Hibernation, email);
  - MCP (`McpAgent`);
  - Polar (webhook Worker);
  - Sentry/Workers Logs;
  - recurring types, tag reminders, templates, automations, refunds, trackers, loans, in PARITY order.
- **P3, with Cloudflare mapping:**
  - AI categorization (Workers AI).

## Order and parallelism

Phase 0 ∥ 1.0 → (1.1 ∥ Phase 4 P0 ∥ 3.9) → 1.2 → (1.3 ∥ 2.4 ∥ 2.5) → 2.6 → 2.7 → 2.8 → 3.10–3.12.
Parallel implementers only with `isolation: worktree` and on separate files.

## Verification

- Every PR: `pnpm format:check && pnpm typecheck && pnpm test`; for UI/API also `pnpm -F @mt/web e2e`.
  - Run on your own port with `E2E_PORT`, with the origin in `TRUSTED_ORIGINS`.
  - Run `pnpm format` after typecheck (`.astro` churn).
- Verifier checks the ground rules: no raw Tailwind colours or `dark:` for colours in components (grep), no imports from outside `components/ui` for UI, no new chart/UI libraries in `package.json`, no upstream code copied, money only through big.js.
- ui-critic: phone/desktop, light/dark, axe (contrast of text, controls and chart colours against the Kumo surfaces); comparison with the moneymatter.app/dashboard screenshot (layout, not colours).
- Money tests: sums of TEXT decimals, currencies, `refAmount`, empty periods.
- After merging to staging, the deployer checks staging and Sentry. Note: the staging API has empty `crons`, so test cron jobs locally or ask the owner.
