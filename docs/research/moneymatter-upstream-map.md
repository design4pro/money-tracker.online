# MoneyMatter upstream map (user-facing)

Source: https://github.com/letehaha/moneymatter at `90fb5fa` (2026-12-03, frontend 0.34.9), shallow clone read-only.
Our snapshot `legacy/moneymatter/` is `ddbec6b` (2026-12-01, frontend 0.34.7), so upstream is newer by two days.
Non-locale differences are small: 69 frontend files and 127 backend files differ (checked with `diff -rq`).
Frontend differences that touch user-visible areas: `ui-header.vue`, `sync-status-tooltip.vue`, `widgets/dashboard-onboarding.vue`,
`widgets/cash-accounts-widget/*` (new `cash-accounts-settings-popover.vue`), `Checkbox.vue`, `api/backup.ts` and `api/budget-plans.ts`.
Backend differences: new `controllers/backup/stored-backups.controller.ts`, new `crons/automatic-backups.ts`, new `controllers/helpers/stream-to-response.ts`.
Paths below are relative to `packages/` of the upstream clone unless stated; the same paths exist in `legacy/moneymatter/packages/` except the items above.

## 1. Stack

| Layer | What | Evidence |
| --- | --- | --- |
| Monorepo | npm workspaces: `backend`, `frontend`, `landing`, `shared` (`@bt/shared`) | `package.json`, `packages/*` |
| Frontend | Vue 3.5, vue-router 5, Pinia, TanStack Vue Query (+ persist), vue-i18n 11, Vite 7, Tailwind 4 | `frontend/package.json` |
| UI | shadcn-vue style (`components.json`, alias `@/components/lib`) on reka-ui, vaul-vue (drawer), vue-sonner, lucide (`@lucide/vue`), d3 charts, v-calendar, leaflet, vue-draggable-plus | `frontend/package.json`, `frontend/components.json` |
| Marketing site | Astro (`packages/landing`), served at `/` in production, app at `/dashboard` etc.; 63 `.astro` + 4 `.vue` | `landing/`, `frontend/src/routes/index.ts` (comment on `/`) |
| Backend | Express 4, Sequelize + Postgres (`pg`), Redis (`ioredis`) + BullMQ, better-auth 1.7, Zod 4 | `backend/package.json` |
| Backend extras | Vercel AI SDK (Anthropic, Google, OpenAI), MCP server, Stripe, Resend, S3 client, OFX parser, PostHog, Sentry | `backend/package.json` |
| Telemetry | PostHog + Sentry on the frontend | `frontend/package.json`, `frontend/src/common/config.ts` |
| i18n | 17 locales, 59 English chunk files | section 9 |

Frontend runtime config comes from `window.__APP_CONFIG__` (Docker entrypoint writes `/config.js`): `API_HTTP`, `API_VER`, `IS_SELF_HOST`, `DISABLE_BANK_LINKING`, `MCP_BASE_URL`, `DOCS_URL`, `POSTHOG_*`, `LOGO_DEV_TOKEN`, `SENTRY_*` (`frontend/src/common/config.ts`).

## 2. Routes

Two layouts: `layouts/dashboard.vue` (guard `redirectRouteGuard`, `baseCurrencyExists`) and `layouts/auth.vue`.
`routes/index.ts` has 92 `component:` entries: 2 layouts, 90 page routes (89 unique components, `automations/editor.vue` serves both create and edit). 19 redirects. Catch-all renders `pages/not-found/not-found.vue`.
Guards (`routes/guards.ts`): `redirectRouteGuard` (session required, else `/sign-in?redirect=`), `baseCurrencyExists` (else `/welcome`), `authPageGuard` (signed-in users go to `/dashboard`; also forwards OAuth authorize params), `billingPageGuard` (needs `canSeeBilling`, else `/settings`).
`meta.navSection` highlights the sidebar group; `meta.i18nChunks` lists locale chunks loaded per route (`i18n/route-guard.ts`).
Column "Guard": D = dashboard layout guards (session + base currency); A = `authPageGuard`; none = public.

### Auth layout (`layouts/auth.vue`: centred page, language selector top right, `noindex`)

| Path | Component (`frontend/src/pages/`) | Purpose | Guard |
| --- | --- | --- | --- |
| `/sign-in` | `auth/login.vue` | Email+password, OIDC/Google/GitHub/Apple buttons (only if server enables them), passkey button, "last used" badge, forgot-password link, demo-expired callout | A |
| `/sign-up` | `auth/register.vue` | Registration | A |
| `/verify-email` | `auth/verify-email.vue` | Email verification | none |
| `/forgot-password` | `auth/forgot-password.vue` | Request reset | none |
| `/reset-password` (const `RESET_PASSWORD_PATH`) | `auth/reset-password.vue` | Finish reset, deliberately no `authPageGuard` | none |
| `/welcome` | `auth/welcome.vue` | Pick base currency after first login (logout button, `billing.seePlans` hint) | session only |
| `/auth/callback` | `auth/oauth-callback.vue` | Social login return | none |
| `/oauth/authorize` | `auth/oauth-authorize.vue` (+ `tool-count-bar`, `toolset-picker`) | MCP/OAuth consent screen (Claude.ai etc.) | none |

### Dashboard layout (D)

| Path | Component | Purpose |
| --- | --- | --- |
| `/` | redirect to `/dashboard` | In prod `/` is Astro landing |
| `/dashboard` | `dashboard/dashboard.vue` | Widget grid |
| `/accounts` | `accounts/accounts.vue` | Account list, groups, bank connections |
| `/account/:id` | `account/account.vue` | Account detail |
| `/accounts/vehicles/:id` | `accounts/vehicle-details.vue` | Vehicle asset with depreciation |
| `/accounts/integrations` | redirect to `/accounts` | |
| `/accounts/integrations/:connectionId` | `accounts/integrations/details.vue` | Bank connection details |
| `/bank-callback` | `bank-callback.vue` | Enable Banking return |
| `/plaid-callback` | `accounts/integrations/plaid-callback.vue` | Plaid return |
| `/loans`, `/loans/:id` | `loans/index.vue`, `loans/detail.vue` | Loans |
| `/investments` | `investments/investments.vue` | Portfolio list |
| `/portfolios/:portfolioId` | `portfolios/portfolio-detail.vue` | Portfolio (tabs: activity, analytics, watchlist) |
| `/portfolios/:portfolioId/holdings/:securityId` | `portfolios/holding-detail.vue` | Holding |
| `/portfolios/:portfolioId/import-transactions` | `portfolios/transactions-import/page.vue` | Trades import wizard |
| `/venture`, `/venture/platforms`, `/venture/deals/:dealId` | `venture/venture.vue`, `platforms.vue`, `deal-detail.vue` | Private-investment deals |
| `/analytics` (redirects to `trends-comparison` on wide layout) | `analytics/index.vue` (left nav + child outlet) | Analytics shell |
| `/analytics/trends-comparison` | `analytics/subpages/annual-overview/index.vue` | Annual overview |
| `/analytics/cash-flow` | `.../cash-flow/index.vue` | |
| `/analytics/net-worth-history` | `.../net-worth-history/index.vue` | |
| `/analytics/pivot-report` | `.../pivot-report/index.vue` | |
| `/analytics/net-worth-drivers` | `.../net-worth-drivers/index.vue` | |
| `/analytics/investment-contributions` | `.../investment-contributions/index.vue` | |
| `/analytics/investment-calculator` | `.../investment-calculator/index.vue` | |
| `/analytics/fire` | `.../fire/index.vue` | FIRE planner, gated by `FEATURES.fire_planner` |
| `/budget`, `/budget/:planId` | `budget/budget.vue`, `budget/budget-plan.vue` | Zero-based budget plan, gated by `budget_plan` |
| `/planned` (redirects to `recurring-payments`) | `planned/index.vue` | Planning shell with tabs |
| `/planned/recurring-payments`, `/:id` | `planned/subscriptions/index.vue`, `subscription-details.vue` | Subscriptions, bills, instalments |
| `/planned/trackers`, `/:id` | `trackers/trackers.vue`, `trackers/trackers-info/index.vue` | Trackers (labelled "Budgets" in i18n chunk `pages/budgets`) |
| `/planned/subscriptions`, `/:id` | redirects | Old URLs kept for reminder emails |
| `/goals`, `/goals/:goalId` | `goals/goals.vue`, `goals/goal-details.vue` | Goals (gated `goals`) |
| `/transactions` | `records/root.vue` | Transaction list/table |
| `/transactions/trash` | `transactions-trash/index.vue` | Trash (demo-restricted) |
| `/transaction-groups` | `transaction-groups/index.vue` | |
| `/transactions/optimizations` | `optimizations/index.vue` | Hub |
| `/transactions/optimizations/transfers` | `optimizations/transfers/index.vue` | Transfer matching |
| `/transactions/optimizations/ai-categorization` | `optimizations/ai-categorization/index.vue` | AI categorisation (tabs: categorize, history) |
| `/transactions/optimizations/reconciliation` | `optimizations/reconciliation/index.vue` | Duplicates, stuck pending (tabs) |
| `/transactions/automations`, `/new`, `/:id` | `automations/index.vue`, `automations/editor.vue` | Rules |
| `/settings` (redirects to appearance on wide layout) | `settings/settings.vue` | Settings shell |
| `/settings/appearance`, `language`, `general` | `settings/subpages/{appearance,language,general}/index.vue` | |
| `/settings/security` + `login-methods`, `sessions`, `password`, `backup`, `danger` | `settings/subpages/security/index.vue` + `pages/*.vue` | |
| `/settings/plan-billing` | `settings/subpages/plan-billing/index.vue` | `billingPageGuard` |
| `/settings/currencies`, `categories`, `tags`, `accounts` (account groups) | `settings/subpages/{currencies,categories,tags,accounts-groups}/index.vue` | |
| `/settings/payees` + `manage`, `settings`; `/settings/payees/:id` | `settings/subpages/payees/*` | |
| `/settings/data-management` + `import`, `export`; `export/configure` | `settings/subpages/data-management/*` | |
| `/settings/data-management/import/{csv,text-source,ynab,budget-bakers-wallet,ms-money,ofx,history}` | `import-export/{csv-import.vue,statement-parser,ynab-import,budget-bakers-wallet-import,ms-money-import,ofx-import,import-history}` | Import wizards |
| `/settings/ai` + `features`, `models`, `connected-apps` (`keys`, `endpoints`, `ai-integrations` redirect) | `settings/subpages/ai/*` | |
| `/settings/shared-with-me` | `shared-with-me/shared-with-me.vue` | |
| `/settings/household` | `settings/subpages/household/index.vue` | Marked "new" (`badgeSince: 2026-05-14`) |
| `/settings/admin` | `settings/subpages/admin/index.vue` | Tab shown only if `user.isAdmin` |
| `*` | `not-found/not-found.vue` | |

Query-param deep link: `?invitation_token=` on any dashboard route opens `ShareInvitationDialog` (`layouts/dashboard.vue`).

## 3. Layout shell (dashboard)

`layouts/dashboard.vue`: `flex h-dvh` row: sidebar | `ScrollArea` (header sticky + `router-view`) | desktop `QuickStartSidebar`; on mobile a `BottomNavbar`, `QuickStartTrigger` + `QuickStartPanel` drawer. The document never scrolls (`html, body { overflow: hidden }` in `styles/global.css`); each page scrolls inside `ScrollArea`.
Mobile breakpoint: `CUSTOM_BREAKPOINTS.uiMobile` (`composable/window-breakpoints`).

Sidebar (`components/sidebar/index.vue`): resizable card (220-420 px, default 300, key `sidebar:width`), collapsible to a rail (`sidebar-rail.vue`). Top: logo `/img/logo.svg` + "MoneyMatter". Then:
- `navigation-links.vue`: Dashboard; Accounts group (All accounts, Loans, Investments, Venture); Transactions group (All transactions, Groups, Optimizations, Automations); Planning group (Budget, Goals, Trackers/"Budgets", Recurring payments); Analytics link (icons imported in `navigation-links.vue`; exact placement not verified). Sliding active-pill indicator. Source of children: `components/sidebar/nav-items.ts`.
- Loans, Investments, Venture are user-toggleable via `userSettings.sidebarNav` (`api/user-settings.ts`), configured in `sidebar-settings-popover.vue`.
- `accounts-view/`: accounts, groups, loans, portfolios, ventures lists with totals.
- `user-menu.vue`: Account details, Help and docs, Community, Update available/version, Logout; trailing "hide amounts" button and collapse button.

Header (`components/ui-header.vue`, sticky, `bg-card dark:bg-background`, `shadow-header`): `DemoBanner`, `TrialBanner`; left: mobile menu sheet, split button "Add transaction" (`ManageTransactionDialog`) + dropdown (Import data, Attach invoice [hidden in demo]); right: Feedback, Support (heart, self-host only), sync/categorisation status popover (if bank linking enabled or connections exist or AI categorising), relink warning, notifications popover, Settings icon.
Sub-shells for Analytics and Settings are their own left-nav cards (collapsible, resizable, compact mode on narrow widths): `pages/analytics/index.vue`, `pages/settings/settings.vue`.
Analytics nav sections: general (Trends comparison, Cash flow, Net worth history, Pivot report), investments (Net worth drivers, Investment contributions, Investment calculator, FIRE).
Settings nav groups: personal (Appearance, Language, General, Security, Plan and billing) and workspace (Currencies, Categories, Tags, Payees, Account groups, Import data, AI, Shared with me, Household, Admin), plus a "Help and docs" link at the bottom.

## 4. Design system

- Components: `frontend/src/components/lib/ui/` (shadcn-vue copies, reka-ui based): action-button, alert-dialog, button, calendar, callout, card, checkbox, collapsible, combobox, date-selector, dialog, drawer, hover-card, label, mapping-table, pill-tabs, popover, radio-group, range-calendar, router-tabs, scroll-area, select, separator, sheet, side-panel, slider, stat-card, status-badge, status-indicator, switch, tabs, toggle, tooltip. Fields in `components/fields`, forms in `components/forms`.
- Tailwind 4 with `@theme` tokens in `styles/global.css` (708 lines); dark mode is a class (`.dark` on `<html>`, `@custom-variant dark`). Extra breakpoints `xxs` 390 px, `xs` 550 px; custom `touch` variant.
- Font: Manrope Variable (`@fontsource-variable/manrope`), `--font-sans`.
- Light tokens: background `rgb(251,251,253)`, foreground `rgb(23,21,31)`, card white, primary `rgb(115,85,190)` (violet), `--primary-text` `rgb(106,75,181)`, muted `rgb(239,239,242)`, muted-foreground `rgb(102,99,122)`.
- Dark tokens (`:root.dark`): background `rgb(11,9,8)` (warm near-black), card `rgb(27,25,23)`, dialog `rgb(20,18,17)`, primary `rgb(130,100,205)`.
- Semantic colours: success, warning `rgb(230 126 34)`, destructive, `app-income/expense/transfer/savings`, `heart`, per-loan-type, per-account-type (checking, saving, credit, cash, investment, crypto, vehicle) and subscription-type tokens.
- Card style: white card + soft violet-tinted shadow (`--card-shadow`) in light; in dark, flat. Buttons carry inner highlight shadow (`--button-shadow`). Radius var `--radius`.
- Z-index tokens: navbar 10, dialog 50, notifications 51, app-lock 100.
- Theme switch: `common/utils/color-theme.ts`, preference `light|dark|system` stored in localStorage `preferred-theme`; UI in Settings > Appearance (`themeSelector.*`).
- Icons: lucide (`@lucide/vue`) plus `@iconify/vue` and local SVGs; logos for accounts via logo.dev (`LOGO_DEV_TOKEN`).
- Accessibility hooks: `sr-only` labels, `aria-label` on icon buttons, `prefers-reduced-motion` block in `global.css`.

## 5. Per-page sections and features (demo-visible pages first)

Component names are files under `frontend/src/pages/<page>/components/` unless stated.

**Dashboard** (`dashboard/dashboard.vue`): `RecoveryMethodBanner`, sticky `PeriodSelector` (month/pay-period aware), edit toolbar (customise, save, cancel), `DashboardGrid` (drag/resize), empty state `DashboardOnboarding` when there are no accounts.
Widget ids (`components/widgets/widget-registry.ts`): balance-trend, spending-pace, spending-categories, tag-analysis, latest-records, category-spending-tracker, cash-flow, taxes, net-worth, cash-accounts, assets-liabilities, credit-utilization, planned-overview, subscriptions-overview, budget, trackers, goals, fire-progress.
Default layout (`DEFAULT_DASHBOARD_LAYOUT`): balance-trend 2 columns, latest-records 1x2 rows, subscriptions-overview, spending-categories. Cached in localStorage `dashboard-layout` (`use-dashboard-layout.ts`); server persistence not verified.
i18n: `pages/dashboard.json` (`dashboard.*`, `widgets.*`).

**Accounts** (`accounts/accounts.vue`): header with sort menu, "Create account", "Create vehicle", `AccountsOverviewCard`, sections: bank connections (`BankConnectionRow`, connect button via `AddIntegrationDialog`), manual accounts and groups (`AccountGroupRow`, `AccountListRow`), shared with me. Empty states. i18n `pages/accounts.json`.
Bank providers in connectors: Monobank, Enable Banking, Lunch Flow, SimpleFIN, Walutomat, Akahu, Plaid (all demo-blocked except Plaid is not in the blocked list).

**Account detail** (`account/account.vue`): relink warning callout, header, details tab (category, default payment type, credit limit, initial balance, external URL, logo picker, visibility toggle, group, archive, delete, link/unlink bank, balance adjustment), right panel tabs "Transactions" and a disabled "Analytics (soon)" tab, sharing panel (demo-blocked), bank-connection actions (sync, load transactions, reconcile duplicates). i18n `pages/account.json`.

**Transactions** (`records/root.vue`): filters panel (or dialog on mobile), saved views menu, list/table view switch, column config popover, upcoming (planned) section, bulk edit/delete, inline edit, trash link. Create/edit via `components/dialogs/manage-transaction` (attachments section gated, demo-blocked). i18n `pages/transactions.json`.

**Planning**: Budget (`budget/`: plan grid by groups and lines, side panel with pace/trend/averages/coverage/goal/notes/scheduled/transactions, suggestion wizard, move money, pools, plan settings sheet, period picker); Goals (list, detail tabs progress / accounts / what-if, feasibility banner); Trackers (list, detail with timeline chart, statistics, smart tracking review, rules, sharing); Recurring payments (list with summary and period selector, details, candidate discovery, mark paid, matching rules).

**Analytics**: eight subpages (section 2); FIRE page gated; investments subpages rely on portfolio data.

**Investments/Portfolios/Venture/Loans**: sidebar-toggleable. Portfolio detail has hero stats and value chart, holdings, cash, activity, analytics vs benchmark, watchlist with alerts (`FEATURES.watchlist`, `portfolio_analytics`).

**Optimizations**: transfer suggestions, AI categorisation (needs AI provider + allowance), reconciliation (duplicates, stuck pending).

**Automations**: condition/action builder, preview panel, apply-to-history dialog.

**Settings**: see nav groups in section 3. Security has automatic backups, stored backups, login methods (passkeys, OAuth), sessions, password, danger zone. Data management has import entry cards and export configure. AI has features, models (bring-your-own key/endpoint), connected apps (MCP).

## 6. Quick-start onboarding

`components/quick-start/*`, store `stores/onboarding.ts`, server-persisted via `api/onboarding`. Desktop: right sidebar; mobile: floating trigger + drawer. Categories and task ids: getting-started (create-account, add-transaction); advanced-transactions (create-transfer, link-refund, link-transactions, split-transaction, mark-transfer-out); organization (create-category, create-tag, create-tracker, create-account-group, setup-tag-reminder, create-subscription); bank-import (connect-bank [needs bank linking], import-csv); analytics (view-annual-overview, view-cash-flow); ai-settings (review-ai-features, configure-ai). Deferred until browser idle (`layouts/dashboard.vue`).

## 7. Conditional features, flags, demo mode

| Switch | Effect | Evidence |
| --- | --- | --- |
| `user.role === 'demo'` (`isDemo`) | Banner with countdown and sign-up link, per-control tooltips via `DemoRestricted`, billing hidden, no plan gating | `stores/user.ts`, `components/demo/*` |
| `DEMO_EXPIRY_HOURS = 4` | Demo account expires 4 h after `createdAt`; banner auto-logs out and redirects to `/sign-in?reason=demo_expired` | `shared/src/const/demo.ts`, `components/demo/demo-banner.vue` |
| `IS_SELF_HOST` | Billing off (`isBillingEnabled`), Support/donate button on, trial banner off | `common/const/billing.ts`, `composable/use-support-button.ts` |
| `DISABLE_BANK_LINKING` | Hides sync status popover unless connections exist; `connect-bank` onboarding task | `ui-header.vue`, `stores/onboarding.ts` |
| Entitlements (`FEATURES`) | `bank_providers, operator_ai, backup_export, backup_restore, data_export, attachments, invoice_matching, fire_planner, budget_plan, smart_tracking, goals, custom_currencies, portfolio_analytics, watchlist`. `isFeatureGated` false for demo and while loading. Trials: invoice matching 5 tries, others day-based | `shared/src/types/billing.ts`, `stores/user.ts` |
| `isAdmin` | `/settings/admin` tab | `settings/settings.vue` |
| Auth features (server) | Email on/off (forgot-password link), Google/GitHub/Apple/OIDC buttons, signups open (sign-up button disabled with tooltip) | `composable/use-auth-features.ts`, `pages/auth/login.vue` |
| `userSettings.sidebarNav` | Hide Loans/Investments/Venture | `components/sidebar/nav-items.ts` |
| `userSettings.showSupportButton` | Support button visibility (self-host) | `use-support-button.ts` |
| Read-only entitlement | `userStore.isReadOnly` | `stores/user.ts` |
| `NewBadge` since date | "new" badge on Household | `settings/settings.vue` |
| Backend env | `SYSTEM_DEMO_DISABLED`, `SYSTEM_MAX_SIGNUPS_ALLOWED`, `OFFLINE_MODE`, `ENABLE_TEST_SEEDING_ENDPOINTS`, `ADMIN_USERS`, provider keys | `backend/src/controllers/demo.controller.ts`, grep of `process.env` |

### Demo mode: how it works (for comparison with moneymatter.app/demo)

- Marketing entry: `landing/src/pages/demo.astro` ("MoneyMatter live demo", auto-clicks the start button via `components/demo-start-button.astro`; copy: "No signup required - Sample data").
- Start: `POST /api/v1/demo` (`backend/src/routes/demo.route.ts`, `controllers/demo.controller.ts`): rate limit 10 per 15 min per IP, fails if `SYSTEM_DEMO_DISABLED=true` or signups closed, creates `ba_user` + credential account with random password and email `demo-<uuid>@demo.local`, applies a pre-generated template, signs in server-side and forwards `Set-Cookie` (session `rememberMe: false`).
- Cleanup: cron every 4 h (`crons/demo-cleanup.ts`), on sign-out (`config/auth-hooks/session-hooks.ts`), template refresh cron (`crons/demo-template-refresh.ts`).
- Seed (`backend/src/services/demo/demo-config.ts` and `seed-*.service.ts`): 36 months of history, base currency USD, currencies USD/EUR/PLN; accounts Main Checking (USD, chase.com), Savings (USD, ally.com), Travel Card (EUR credit card, limit 3000, revolut.com), Cash; tags Reimbursable, Vacation, Subscription; subscriptions Netflix, Apple One, Spotify, YouTube Premium, Adobe Creative Cloud, Amazon Prime, ChatGPT Plus; trackers Groceries, Eating Out, Shopping; goals Emergency fund, New laptop, Trip to Japan, Car down payment; budget plan "Monthly budget" with groups Bills, Everyday, Life; automations "Rideshare -> Taxi", "Coffee runs", "Grocery stores"; portfolio holdings AAPL, VOO, MSFT, BTC, ETH, SOL; vehicles, loans, account groups, payees (seeders exist: `seed-investments`, `seed-account-groups`, `seed-payees`, `seed-transaction-extras`, `seed-subscriptions`).
- Controls refused in demo (typed list `DemoBlockedFeature`, `frontend/src/common/const/demo.ts`): passkey add, attach file, backup export/restore, all bank connectors (+ import accounts), change password, connect OAuth provider, create/delete portfolio, data export, household invites/permissions/leave, account/tracker sharing, share-invitation accept/decline. Files using `DemoRestricted`/`isDemo`: connectors in `pages/accounts/integrations/components/*-connector.vue`, `pages/investments/investments.vue`, `pages/settings/subpages/{security,household,data-management}`, `pages/transactions-trash/index.vue`, sharing dialogs. Header hides "Attach invoice" for demo.
- Demo-visible routes: everything in the dashboard layout is reachable; restricted controls are disabled with the tooltip `demo.featureNotAvailable`. Plan-billing is hidden (`canSeeBilling` false).

## 8. Not user-facing (API/server only)

Express route modules (`backend/src/routes/`): `webhooks.route.ts`, `oauth-metadata.route.ts`, `mcp.route.ts`, `better-auth-extensions.route.ts`, `sse.route.ts`, `client-logs.route.ts`, `github.route.ts`, `landing.route.ts` (FAQ), `brand-logos.route.ts`, `logo-images.route.ts`, `resource-leases.route.ts`, `background-jobs.route.ts`, `tag-reminders.route.ts`, `tests.route.ts` (test seeding, `ENABLE_TEST_SEEDING_ENDPOINTS`), `admin.route.ts` (backs the admin tab), `exchange-rates.ts`, `stats.route.ts`.
Crons (`backend/src/crons/`): ai-usage-month-end, attachments-orphan-sweep, automatic-backups, balance-revalue-sweep, bank-accounts-sync, budget-plans-purge, coingecko/crypto/http rates sync, demo-cleanup, demo-template-refresh, gift-delivery, goals-reached-check, purge-deleted-portfolios, securities-daily-sync, share-invitations-expire, share-resource-orphan-cleanup, stuck-pending-check, subscription-auto-record, subscription-candidate-detection, subscription-reminders-check, tag-reminders-check, tracker-rules-sync, tracker-smart-scan, transactions-trash-purge, watchlist-alert-emails.
Also: backend i18n (`backend/src/i18n/locales/*.json`, email and API messages), `docs/` (self-hosting, import architecture notes), `packages/shared` types, e2e and unit tests.
Marketing site pages (not the app): `landing/src/pages/{index,demo,gift,support,privacy-policy,terms-of-use}.astro`, `features/*` (dashboard, budgeting, bank-sync, fire-planner, import-transactions, export-and-backup, family-sharing, ai-categorization, analytics-and-reports, automation-rules, categories-and-tags, ...), `alternatives/*` (ynab, monarch, microsoft-money, wallet-by-budgetbakers), `guides/*`; locales de, es, fr, it, pt-br, uk in `landing/src/content`.

## 9. i18n

Frontend: `frontend/src/i18n/locales/chunks/<locale>/<chunk>.json`, 17 locales (ar, da, de, en, es, fr, id, it, nl, pl, pt-BR, ru, sk, uk, vi, zh-CN, zh-TW); English is the Crowdin source (`crowdin.yml`). Chunks load per route (`meta.i18nChunks`, `i18n/route-guard.ts`); check script `frontend/scripts/check-i18n-keys.mjs`.
Chunk -> top-level key roots and counts (leaf strings in `en`):
- Always loaded: `common.json` 442 (`common`, `accountGroups`, `validation`, `notifications`, `currencyNames`, `fileDropzone`; ), `dialogs.json` 689, `forms.json` 307 (`forms`, `fields`), `layout.json` 218 (`navigation`, `sidebar`, `header`, `themeSelector`, `feedback`, `syncStatusTooltip`, `banners`, `relinkWarning`, `dashboard.onboarding`), `errors.json` 18.
- `auth/`: sign-in 24, sign-up 23, verify-email 11, password-reset 29, welcome 27, oauth-authorize 39 (root `auth`/`oauth`).
- `pages/`: dashboard 369 (`dashboard`, `widgets`), accounts 38, account 323, account-integrations 368, transactions 288 (`transactions`, `records`), analytics 517 (`analytics`, `pivotReport`, `netWorthDrivers`, `investmentContributions`, `netWorthHistory`), budget-plans 627 (`budgetPlans`), budgets 285 (trackers list), budget-details 108, planned 304, goals 259, loans 170, investments 27, portfolio-detail 365, investments-import 130, venture 168, optimizations 192, automations 194, payees 136, household 52, shared-with-me 21, import-* chunks (csv 253, statement 157, ynab 54, bakers-wallet 98, ms-money 101, ofx 83, shared 72, history 21).
- `settings/`: index 20, appearance 18, language 9, general 100, security 235, plan-billing 123, currencies 276, categories 35, tags 70, accounts-groups 73, data-management 64, ai 176, ai-integrations 39, admin 106.
Backend i18n is separate (`backend/src/i18n/locales`).
Key conventions seen (chunk of `demo.*` not verified): `navigation.*`, `header.*`, `demo.banner.{message,resets,signUp,timeFormat.*}`, `demo.featureNotAvailable`, `demo.sessionExpiredNotice`, `auth.login.*`, `auth.welcome.*`, `settings.navigation.*`, `analytics.navigation.*`, `dashboard.widgets.registry.<id>.{name,description}`, `accounts.sections.*`.

## 10. Notes for the port (what depends on server features)

1. Demo needs: per-visitor temporary user, template-based seed, server-side sign-in, 4 h expiry + cleanup cron, per-IP rate limit, role `demo` (`USER_ROLES.demo`) exposed on `/user` so the UI can switch banner and restrictions.
2. Auth surface: better-auth with passkeys, OAuth providers, OIDC, email verification and reset, session list; the sign-in page adapts to `/auth` features endpoint (`api/auth`).
3. Entitlements object on the user payload drives plan gating (`features`, `trialUsage`, `featureTrials`, `readOnly`, `subscriptions`); with `IS_SELF_HOST` (or demo) it is effectively bypassed in UI.
4. SSE (`sse.route.ts`) feeds sync status, categorisation progress and notifications in the header.
5. AI (categorisation, statement parser, invoice matching, models) and MCP/OAuth consent are server-heavy and only partly visible in a demo.
6. Landing site lives separately from the app; `/` and `/demo` are Astro pages, not Vue routes.

Unconfirmed: exact on-screen text and layout of moneymatter.app (not fetched), widget contents beyond file names and i18n keys, whether the hosted site runs a version newer than `90fb5fa`.
