# Sidebar: five main items and an accounts tree

## Goal

The app sidebar gets the shape of the MoneyMatter live demo, in our Kumo-on-shadcn look:

- **Five main items:** Dashboard, Accounts, Transactions, Planning (Budget, Goals, Recurring) and Analytics.
- **Settings holds the rest.** Categories, Tags, Payees and Import and export become sub-pages of Settings. The old URLs redirect to the new ones.
- **An ACCOUNTS section below the nav.** Accounts are grouped by their type (`category`). Each group can be collapsed and shows its total in the base currency, with "≈" when some amounts were converted. Each account shows its own balance in its own currency. The section header has an options menu and an "Add account" link.
- **Phones:** the bottom bar shows the same five items, and the sheet sidebar has the same tree.

Today the sidebar has 11 flat links and a flat list of active accounts.

This is roadmap Phase 1, step 1 (`docs/plans/moneymatter-gap-roadmap.md` on `origin/staging`). Ground rules 3 to 5 apply: shadcn only, Kumo tokens only, no raw colours and no `dark:`.

**Out of scope:** portfolios, ventures, user-defined account groups, credit limits in totals (`creditLimit` arrives in step 1.3), and the dashboard grid (step 1.2).

**Branch:** `feat/sidebar-accounts-tree`. Cut it from `origin/staging` only **after `feat/kumo-foundation` has merged**. This plan uses that branch's `components/ui/{sidebar,collapsible,dropdown-menu}.tsx`, `tokens.css`, `text-caption` and `Sidebar variant="inset"` styling. Open the PR against `staging`.

## Facts found while planning

These shape the plan:

1. **No new API is needed.** `AccountDto` already has `currentBalance` (in the account's own currency) and `refCurrentBalance` (in the base currency, at the rate of each transaction). The base currency comes from `GET /api/settings` through `getSettingsFn` (`apps/web/src/server/api.ts:100`). The shell loader does not call it yet, so this plan adds that call.
2. **When there is no base currency**, `refCurrentBalance` equals the account's own amount (`apps/api/src/routes/accounts.ts:68`). A sum of mixed currencies would then be meaningless.
3. **Changing the base currency revalues balances later, not right away.** `PUT /settings` starts `LedgerDO.revalue()` after it responds (`apps/api/src/routes/currencies.ts:61`). For a moment, the totals may still use the old base.
4. **The account form has no type field.** `AccountForm` cannot set `category`, so every new account lands in "general". Only the edit panel can change it, and it shows raw slugs such as `current-account`. Grouping by type only helps if the user can pick the type, so this plan adds the field.
5. **There is no Analytics page.** No route exists for it.
6. **shadcn's sidebar remembers open/closed but never reads it back.** `SidebarProvider` writes a `sidebar_state` cookie (`components/ui/sidebar.tsx:72`), but `_app.tsx` never reads it, so the sidebar always opens after a reload.
7. **The phone sheet sometimes stays open.** The close-on-navigate effect watches only `pathname` (`app-sidebar.tsx:126`). Moving from one account's transactions to another's keeps the same pathname, so the sheet stays open.
8. **Most e2e specs use one helper.** They navigate through `navigateTo()` in `apps/web/e2e/helpers.ts`, which clicks links inside `navigation "Main"`. Fixing that helper fixes most specs.
9. **Upstream reference:** `legacy/moneymatter/packages/frontend/src/components/sidebar/`. Totals logic is in `accounts-view/helpers/account-totals.ts` ("≈" when any account's currency differs from the base). Section open state is kept in localStorage (`use-nav-collapse.ts`). Accounts are sorted by name (`accounts-list.vue`). This is a behaviour spec only. Upstream sums with JS numbers; we use big.js.
10. **Web unit tests run in vitest with jsdom**, not the workers pool (`apps/web/vitest.config.ts`). `~/server/api` must be mocked, because it imports `cloudflare:workers`.

## Decisions

### Navigation layout

| Place                                         | Items                                                                                                                                                                                        |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sidebar header                                | Logo, links to `/dashboard`                                                                                                                                                                  |
| `nav "Main"`                                  | Dashboard `/dashboard` · Accounts `/accounts` · Transactions `/transactions` · **Planning** (collapsible: Budget `/budget`, Goals `/goals`, Recurring `/recurring`) · Analytics `/analytics` |
| `nav "Accounts"`                              | The ACCOUNTS section (see below)                                                                                                                                                             |
| Sidebar footer, `nav "User"`                  | Settings `/settings` · email · Sign out                                                                                                                                                      |
| Bottom bar (below 768px), `nav "Quick links"` | Dashboard · Accounts · Transactions · Planning (→ `/budget`) · Analytics                                                                                                                     |

The footer nav is named "User", not "Account". Playwright matches landmark names by substring, so "Account" would also match "Accounts".

### Planning: collapsible sub-items, no landing page

- In the sidebar, Planning uses the shadcn sidebar-07 pattern: `Collapsible asChild` → `SidebarMenuItem` → `CollapsibleTrigger asChild` → `SidebarMenuButton` (a button, not a link), then `CollapsibleContent` → `SidebarMenuSub`.
- **When it is open:** closed by default. It opens by itself when the current page is Budget, Goals or Recurring. The user can still close it, and their choice is saved (see "Collapse state").
- **Budget, Goals and Recurring keep their URLs.** No redirects are needed.
- **Each of those three pages shows a small section nav** (`nav "Planning"`: Budget · Goals · Recurring) above its heading. On a phone, the bottom bar's Planning item lands on Budget. The section nav reaches Goals and Recurring without opening the sheet.
- **Why no `/planning` landing page:** the demo has none, and a page of three links adds a click.

### Settings: sub-routes, not Tabs

Radix `Tabs` are in-page panels: buttons with `role="tab"`. These are separate pages with their own URL, title, loader and back-button history, so they need links. The sub-nav is a `nav "Settings"` of links. Each link is a shadcn `Button asChild variant="ghost"`, and TanStack's `Link` sets `aria-current="page"`. The designer styles the current link like a Kumo tab, with tokens.

| New URL                | Content (moved from)                                         | `h1`              | Old URL → redirect  |
| ---------------------- | ------------------------------------------------------------ | ----------------- | ------------------- |
| `/settings`            | Base currency, user currencies (`routes/_app/settings.tsx`)  | Settings          | —                   |
| `/settings/categories` | `CategoriesPanel` (`routes/_app/categories.tsx`)             | Categories        | `/categories` → 301 |
| `/settings/tags`       | `TagsPanel` (`routes/_app/tags.tsx`)                         | Tags              | `/tags` → 301       |
| `/settings/payees`     | `PayeesPanel` (`routes/_app/payees.tsx`)                     | Payees            | `/payees` → 301     |
| `/settings/data`       | Import/export, restore, delete user (`routes/_app/data.tsx`) | Import and export | `/data` → 301       |

- **Headings:** each sub-page keeps its own `h1`, which names the page. Document titles become e.g. "Categories - Settings - money-tracker.online". This keeps every existing heading check in the tests valid.
- **The sub-nav labels** are: General, Categories, Tags, Payees, Import and export.
- **Redirects:** each old route file becomes a stub whose `beforeLoad` throws `redirect({ to: '/settings/…', statusCode: 301 })`. The stubs stay under `_app`, so a signed-out visitor goes to `/login?redirect=/categories` first, then on to the new URL.

### Analytics

Analytics links to a new `/analytics` page built only from data we already have. It shows a month switcher, a 12-month cash-flow chart with its table, and spending by category for the chosen month with its table. It reuses `TrendChart` and `SpendingStructure` from `components/charts.tsx` and `getOverviewFn`. Its validator learns `months`; the API already accepts up to `MAX_TREND_MONTHS`.

This is open question 1. If the owner says no, drop step 10 and leave Analytics out of `MAIN_NAV` until Phase 2. The plan works with four items too.

### ACCOUNTS section

**Header row.** It has three parts:

- the label "Accounts" (`SidebarGroupLabel`, `aria-hidden`, as now; the `nav "Accounts"` gives the name);
- an options button, "Account list options" (`DropdownMenu`), with two items:
  - "Hide zero balances" (`DropdownMenuCheckboxItem`, saved in the cookie);
  - "Manage accounts" (a link to `/accounts`);
- an "Add account" **link** to `/accounts?add=1`.

The "Add account" control must be a link, not a button. The e2e helper `addAccount` clicks `button "Add account"` on the Accounts page. A second button with that name would break it.

**Groups.** There is one per account type that has at least one active account:

- **Order:** groups follow `ACCOUNT_CATEGORIES`. An unknown `category` string goes into an "Other" group at the end.
- **Structure:** each group is `Collapsible` → `SidebarGroup` → `SidebarGroupLabel asChild` → `CollapsibleTrigger` (a button). Then comes `CollapsibleContent` → `SidebarGroupContent` → `SidebarMenu`.
- **The trigger row** holds a chevron (rotated when open), the group label (it truncates), and the group total (it never truncates).
- **Default:** groups are open. Closed groups are saved.
- **Archived accounts are left out**, as now.

**Account rows.** They work as today, with three changes:

- Each row links to `/transactions?accountId=…`. The name truncates. `Money` shows the balance in the account's own currency, in caption size.
- The row is marked current (`isActive`) when the URL is `/transactions` and its `accountId` matches.
- Within a group, rows are sorted by name with `localeCompare(…, 'en-GB')`, as in the demo. The Accounts page keeps its own order.

**Group total.** The rules live in `lib/account-groups.ts`, use big.js only, and are unit-tested:

| Base currency | Accounts in the group            | Shown                                                                                                  |
| ------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| set           | all in the base currency         | Σ `currentBalance`, exact, e.g. "PLN 1,234.00"                                                         |
| set           | at least one in another currency | "≈ " + Σ (base-currency accounts: `currentBalance`; others: `refCurrentBalance`), in the base currency |
| not set       | all in one currency              | Σ `currentBalance` in that currency, exact                                                             |
| not set       | mixed currencies                 | no total                                                                                               |

- **What the total adds up:** the total covers every active account in the group, including ones with "Exclude from statistics". That way it matches the rows the user sees (open question 3). Zero balances add nothing, so hiding them never changes the total.
- **How "≈" is read:** it is printed as `<span aria-hidden="true">≈ </span><span class="sr-only">approximately </span><Money …/>`. A screen reader hears "Cash, approximately PLN 1,234.00".
- **Zero totals are still shown** ("PLN 0.00"). The demo hides them. Showing them is clearer, and the designer may change this.
- **Negative totals** (credit cards, loans) come out as "−PLN 500.00" in the danger colour, through `Money`.

**Empty states:**

- No active accounts: the text "No accounts yet." plus the header's "Add account" link.
- "Hide zero balances" hides every account: the text "Every account has a zero balance." plus a "Show them" button that turns the option off.
- The shell's data failed to load (`AppError`): the section is left out, as now.

### Collapse state: a cookie, so the server renders the right state

One cookie, `mt_sidebar`, holds pairs such as `planning:1,cash:0,credit-card:0,hz:1`. Missing keys use their defaults:

- `planning` closed;
- groups open;
- `hz` (hide zero balances) off.

**Reading it:**

- Only keys we know are accepted (`planning`, `hz`, `ACCOUNT_CATEGORIES`, `other`). Anything else is ignored. A broken value gives the defaults.
- `lib/read-sidebar-state.ts` reads it with `createIsomorphicFn()` from `@tanstack/react-start`. On the server it calls `getCookie('mt_sidebar')` and `getCookie('sidebar_state')` from `@tanstack/react-start/server`. In the browser it parses `document.cookie`.
- The `_app` loader returns the result, so the server-rendered HTML already has the right groups open. Hydration then matches it, with no flash and no mismatch.

**Writing it:**

- The browser writes it from the `onOpenChange` handlers: `path=/; max-age=31536000; SameSite=Lax`.
- It is not `HttpOnly`, because the browser has to write it. It holds no personal data.

**Why not localStorage:** the server cannot read it. The page would first render with every group open, then jump.

**The same reader also returns `sidebar_state`.** `_app.tsx` passes it as `SidebarProvider defaultOpen`, so a desktop sidebar that the user closed stays closed after a reload (fact 6).

### Keyboard and screen reader

- **Landmarks:** `nav "Main"`, `nav "Accounts"`, `nav "User"`, plus `nav "Settings"` and `nav "Planning"` on those pages.
- **Tab order:** skip link → logo → the five main items (and the Planning sub-items when open) → options → Add account → each group trigger, then its account links when open → Settings → Sign out.
- **Collapsed content is unmounted** (Radix default), so hidden links are not tab stops.
- **Triggers are plain buttons.** Enter and Space toggle them. Radix sets `aria-expanded` and `aria-controls`.
- **No `role="menu"` and no arrow-key handling.** This is a list of links, not a menu.
- **Current page:** `aria-current="page"` is set by `Link` on an exact match. The bottom bar's Planning item and the sidebar Planning trigger are not links to the current page. When a Planning page is open, they get `aria-current="true"` (current section) and the active style.
- **Existing shortcuts stay:** Ctrl/Cmd+B toggles the sidebar, and Ctrl/Cmd+K opens search. Search still lists every account, so an account in a closed group is still reachable by keyboard.
- **Focus after "Add account":**
  - The accounts route opens the dialog when `add=1` is in the URL, then strips the parameter with `navigate({ search: {}, replace: true })`. A reload or Back does not reopen it.
  - On close, focus goes back to the sidebar link if it still exists (desktop). Otherwise it goes to the page's "Add account" button, passed to `FormDialog` as `returnFocus`.
- **Touch targets:**
  - Main rows are already 36px / 44px on coarse pointers.
  - The shadcn defaults that are too small are fixed with classes where they are used, without editing `components/ui/*`:
    - `SidebarMenuSubButton` (28px) and the group trigger (`SidebarGroupLabel`, 32px) get `h-9 pointer-coarse:h-11`.
    - The header icon controls get `size-8 pointer-coarse:size-11`.
  - Bottom bar items stay at least 48px tall.
- **Label contrast:** the group label must not use the shadcn default `text-sidebar-foreground/70`, which lowers contrast with opacity. Use a text token that passes 4.5:1 on `recessed`, picked by the designer and checked by axe.
- **Motion:** the chevron rotation uses `motion-safe:` and the 100ms token. With reduced motion it is instant.

## Changes

### `packages/shared/src/accounts.ts`

- Add `export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number]`.
- Add `ACCOUNT_CATEGORY_LABELS: Record<AccountCategory, string>`, singular, for forms and the table: General, Cash, Current account, Credit card, Savings, Bonus, Insurance, Investment, Loan, Overdraft, Crypto, Vehicle.
- Add `ACCOUNT_CATEGORY_GROUP_LABELS: Record<AccountCategory, string>`, plural, for sidebar groups: General, Cash, Current accounts, Credit cards, Savings, Bonus, Insurance, Investments, Loans, Overdrafts, Crypto, Vehicles.
- The mobile app can reuse both.

### `apps/web/src/lib/account-groups.ts` (new, pure)

- `groupAccounts({ accounts, baseCurrencyCode, hideZero }): AccountGroup[]`, where `AccountGroup = { key: AccountCategory | 'other'; label: string; accounts: AccountDto[]; total: { amount: string; currency: string; approx: boolean } | null }`.
- It filters to `status === 'active'`, groups by category in `ACCOUNT_CATEGORIES` order with "Other" last, sorts by name, and computes the total from the table above.
- Sums use `new Big(…).plus(…)` and output `.toFixed()`. There is never a `Number()`.
- `hideZero` drops accounts whose `currentBalance` is zero (`new Big(x).eq(0)`) and drops groups left empty. Totals are computed before the filter.

### `apps/web/src/lib/sidebar-state.ts` (new, pure) and `apps/web/src/lib/read-sidebar-state.ts` (new)

- `sidebar-state.ts` holds: `SidebarState = { open: boolean; planningOpen: boolean; closedGroups: string[]; hideZero: boolean }`, `DEFAULT_SIDEBAR_STATE`, `parseSidebarCookie(raw: string | undefined)`, `serializeSidebarCookie(state)`, and `writeSidebarCookie(state)` (browser only).
- `read-sidebar-state.ts` holds the isomorphic reader. It is a separate file so unit tests can import the pure helpers without `@tanstack/react-start/server`.

### `apps/web/src/lib/navigation.ts` (new)

- `MAIN_NAV`: the five items. Planning has `children`. Each item has `{ to, label, icon }`, with lucide icons: Dashboard `LayoutDashboard`, Accounts `Wallet`, Transactions `ArrowLeftRight`, Planning `CalendarRange`, Analytics `ChartColumn`. Children: Budget `PiggyBank`, Goals `Target`, Recurring `Repeat`.
- `PLANNING_LINKS` and `SETTINGS_LINKS`.
- `PAGE_LINKS`: a flat list of every destination, for the command palette, including Settings and its sub-pages.
- `isPathActive(to, pathname)` (exact match or a `to/` prefix; `/settings` is exact only) and `isPlanningPath(pathname)`.
- This replaces `NAV_ITEMS` in `app-sidebar.tsx`.

### `apps/web/src/components/app-sidebar.tsx` (rewrite)

- `<Sidebar variant="inset">`.
- `MainNav` renders `MAIN_NAV`, with Planning as a collapsible. Its `open` state starts from `sidebarState.planningOpen || isPlanningPath(pathname)`. An effect sets it to open when the pathname enters a Planning page. Changes are written to the cookie.
- `AccountsSection` comes from the new `sidebar-accounts.tsx`.
- The footer becomes `nav "User"`, holding a `SidebarMenu` with the Settings link (active on `/settings/*`), then the email and Sign out, as now.
- The sheet closes when `location.href` changes, not only `pathname` (fact 7).
- Props: `{ email?, accounts?, baseCurrencyCode?, sidebarState }`.

### `apps/web/src/components/sidebar-accounts.tsx` (new)

- `AccountsSection`, `AccountGroupItem` and `GroupTotal`, as described in Decisions.
- It owns the closed-groups and hide-zero state, starting from `sidebarState`, and writes the cookie on change.

### `apps/web/src/components/section-nav.tsx` (new)

- `SectionNav({ label, links })` renders `<nav aria-label={label}>` with a wrapping row of `Button asChild variant="ghost" size="sm"` links. `/settings` uses `activeOptions={{ exact: true }}`.
- The row wraps instead of scrolling sideways (No Sideways Scroll Rule).
- Used by the Settings layout and by the three Planning pages.

### `apps/web/src/components/bottom-nav.tsx`

- Five items from `MAIN_NAV`, with Planning linking to `/budget`, in `grid-cols-5`.
- The active style is set from `isPathActive` / `isPlanningPath` instead of `activeProps`, so Planning is active on `/goals` and `/recurring` too. Planning gets `aria-current="true"` there.

### `apps/web/src/components/command-palette.tsx`

- Use `PAGE_LINKS` instead of `NAV_ITEMS`. "budg" must still match only "Go to Budget".

### `apps/web/src/components/account-form.tsx`, `account-panels.tsx`, `accounts-table.tsx`

- `AccountForm` gets an "Account type" `NativeSelect` (default `general`, options from `ACCOUNT_CATEGORY_LABELS`) and sends `category`. The API already accepts it (`createBody` in `apps/api/src/routes/accounts.ts`).
- `EditAccountPanel` shows the labels instead of slugs.
- `AccountsTable` shows the label instead of the slug.

### `apps/web/src/routes/_app.tsx`

- The loader adds `getSettingsFn()` to its `Promise.all` and calls `readSidebarState()`. It returns `{ ...newTransactionData, baseCurrencyCode, sidebarState }`.
- `Shell` passes only the `NewTransactionData` fields to `NewTransactionProvider`, not the whole loader object.
- `SidebarProvider defaultOpen={sidebarState.open}`.
- `AppError` uses `DEFAULT_SIDEBAR_STATE`.

### Routes

- `routes/_app/settings.tsx` becomes a layout: `SectionNav label="Settings" links={SETTINGS_LINKS}` + `<Outlet />`. It has no loader.
- New `routes/_app/settings/index.tsx`: the current settings page (loader, forms, `h1` "Settings").
- New `routes/_app/settings/{categories,tags,payees,data}.tsx`: the current page bodies, moved unchanged apart from route ids and titles.
- `routes/_app/{categories,tags,payees,data}.tsx` become redirect stubs.
- `routes/_app/{budget,goals,recurring}.tsx`: add `<SectionNav label="Planning" links={PLANNING_LINKS} />` above the header row. Nothing else changes; the files do not move.
- `routes/_app/accounts.tsx`:
  - `validateSearch` gets `add?: true`;
  - when `add` is set, open the "Add account" dialog and strip the parameter;
  - pass a ref to the page's "Add account" button as `returnFocus`.
- New `routes/_app/analytics.tsx` (if open question 1 is yes): `validateSearch` for `month`, a loader with `getOverviewFn({ data: { month, months: 12 } })`, `h1` "Analytics", `MonthNav`, `TrendChart` + table, `SpendingStructure` + table, and the same "Choose a base currency in Settings first" state the dashboard has.
- `MonthNav` (`components/month-nav.tsx`) widens its `to` type to `'/budget' | '/dashboard' | '/analytics'`.
- `apps/web/src/routeTree.gen.ts` is regenerated by the TanStack plugin (`pnpm -F @mt/web dev` or `build`). Do not hand-edit it.

### `apps/web/src/server/api.ts`

- The `getOverviewFn` validator accepts `{ month?: string; months?: number }` and adds `months` to the query string.

### Docs

- `DESIGN.md` → "Navigation": see "DESIGN.md additions" below.
- `docs/cloudflare-port/PARITY.md`: add a row "Sidebar: accounts grouped by type with base-currency totals; Settings sub-pages", marked done. Note that portfolios, ventures and user-defined groups are cut or later.

## Steps

1. **Branch:** after `feat/kumo-foundation` merges, `git fetch && git switch -c feat/sidebar-accounts-tree origin/staging`. Copy this plan in.
2. **Shared labels:** add the type and the two label maps to `packages/shared/src/accounts.ts`. Run `pnpm -F @mt/shared exec tsc --noEmit`.
3. **Totals, test first:** write `apps/web/test/account-groups.test.ts` (cases under Tests), then `lib/account-groups.ts`.
4. **Cookie state, test first:** write `apps/web/test/sidebar-state.test.ts`, then `lib/sidebar-state.ts`, then `lib/read-sidebar-state.ts`.
5. **Navigation data, test first:** write `apps/web/test/navigation.test.ts`, then `lib/navigation.ts`.
6. **Settings sub-routes:**
   - Add `section-nav.tsx`, the settings layout and the five sub-routes, and turn the four old routes into redirect stubs. Regenerate the route tree.
   - Update `navigateTo` in `e2e/helpers.ts` (see Tests).
   - Run `pnpm -F @mt/web e2e -- settings-categories-trash tags payees import-export delete-account splits`.
7. **Planning section nav:** add `SectionNav` to Budget, Goals and Recurring.
8. **Sidebar rewrite:**
   - Write `MainNav` with the Planning collapsible, the footer `nav "User"`, `variant="inset"`, the href-based sheet close, and `PAGE_LINKS` in the command palette.
   - Run `pnpm -F @mt/web e2e -- shell`.
9. **Accounts section:**
   - Add `sidebar-accounts.tsx`, the `_app.tsx` loader changes (settings + cookie + `defaultOpen`), the "Add account" link + `add=1` on the accounts route, and the "Account type" field in the form, panel and table.
   - Update the `AccountForm` unit test: the POST body now includes `category: 'general'` (`apps/web/test/forms.test.tsx:84`).
   - Add a render test for `GroupTotal`.
10. **Bottom bar:** five items with section-active logic.
11. **Analytics page** (only if open question 1 is yes): the `getOverviewFn` `months` param, `routes/_app/analytics.tsx` and the `MonthNav` type.
12. **New e2e specs and a11y:** add `e2e/sidebar.spec.ts` and `e2e/settings-nav.spec.ts`, and extend `e2e/a11y.spec.ts`.
13. **Docs:** update `DESIGN.md` and `PARITY.md`.
14. **Checks:**
    - `pnpm format:check && pnpm typecheck && pnpm test`, then `pnpm format`.
    - `E2E_PORT=<port> pnpm -F @mt/web e2e`, with that origin in `TRUSTED_ORIGINS`.
    - The raw-colour grep from the roadmap's Verification section.

## Tests

### Unit (vitest, jsdom, `apps/web/test/`)

`account-groups.test.ts` covers:

- **Empty input:** `[]` gives `[]`.
- **Archived accounts are left out.**
- **Group order** follows `ACCOUNT_CATEGORIES`. An unknown category goes to "Other", last.
- **Sorting** by name inside a group.
- **Same currency, exact sums:** `'0.1' + '0.2'` gives `'0.3'`, as an exact string with no float error.
- **Mixed currencies with a base:**
  - accounts in the base currency use `currentBalance`;
  - others use `refCurrentBalance`;
  - `approx: true`, and the currency is the base.
- **No base, one currency:** an exact total in that currency.
- **No base, mixed currencies:** `total: null`.
- **Negative totals:** credit card −500 + overdraft 0 gives `'-500'`.
- **`hideZero`:**
  - drops zero accounts and groups left empty;
  - leaves totals unchanged;
  - `'0.00'` counts as zero.

`sidebar-state.test.ts` covers:

- **Round trip:** parse → serialize → parse gives the same state.
- **Bad input gives defaults:** an empty value, garbage, and unknown keys.
- **Duplicate keys:** the last one wins.
- **The `sidebar_state` value** (`true` / `false`) maps to `open`.

`navigation.test.ts` covers:

- `isPathActive('/settings', '/settings/tags')` is false; `isPathActive('/settings/tags', '/settings/tags')` is true.
- `isPlanningPath` is true for `/budget`, `/goals` and `/recurring`, and false for `/budgets-x`.
- `PAGE_LINKS` contains every route in `MAIN_NAV`, `PLANNING_LINKS` and `SETTINGS_LINKS`, once each.

Component tests (`components.test.tsx`):

- `GroupTotal` renders "≈" hidden from screen readers plus the sr-only "approximately", and renders no "≈" when the total is exact.
- `AccountForm` sends `category`.

### e2e (Playwright, `apps/web/e2e/`)

**Selectors that will break, and the fix:**

| File                                                                                              | What breaks                                                                                                                                                                      | Fix                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `helpers.ts` → `navigateTo`                                                                       | Categories, Tags, Payees and "Import and export" are no longer in `nav "Main"`. Budget, Goals and Recurring are hidden while Planning is closed. Settings moved to `nav "User"`. | Keep the same names and change only how each is reached. **Planning pages:** in `nav "Main"`, click `button "Planning"` if its `aria-expanded` is `false`, then the link. **Settings:** `nav "User"` → link "Settings". **Settings sub-pages:** Settings first, then `nav "Settings"` → link. Then wait for the `h1` as now. Add `'Analytics'` to the name union. |
| `shell.spec.ts:21-31` (narrow screen menu)                                                        | Clicks Settings inside `nav "Main"`                                                                                                                                              | Use `nav "User"`                                                                                                                                                                                                                                                                                                                                                  |
| `shell.spec.ts:45-50` (bottom bar)                                                                | Clicks "Budget" in `nav "Quick links"`                                                                                                                                           | Click "Planning"; expect `h1` "Budget"                                                                                                                                                                                                                                                                                                                            |
| `shell.spec.ts:34-43` (Ctrl+K "budg")                                                             | Should still pass                                                                                                                                                                | Check that `PAGE_LINKS` gives exactly one "Go to Budget"                                                                                                                                                                                                                                                                                                          |
| `shell.spec.ts:10-19`, `ledger.spec.ts:104-109` (`nav "Accounts"` → link `/Wallet/`, `/Savings/`) | Should pass: groups are open by default, and the new "Add account" link does not match                                                                                           | Verify only                                                                                                                                                                                                                                                                                                                                                       |
| `helpers.ts` → `addAccount`                                                                       | Would break if the sidebar "Add account" were a button                                                                                                                           | It is a link. Verify only.                                                                                                                                                                                                                                                                                                                                        |

These specs reach moved pages only through `navigateTo`, so the helper fixes them without edits. Run all of them: `bulk`, `budget`, `dashboard`, `delete-account`, `goals`, `import-export`, `ledger`, `payees`, `recurring`, `settings-categories-trash`, `splits`, `tags`, `transfers`.

**New `e2e/sidebar.spec.ts`:**

1. **Main nav:**
   - `nav "Main"` lists exactly Dashboard, Accounts, Transactions, Planning, Analytics, in that order.
   - Planning is `aria-expanded="false"`; clicking it shows Budget, Goals and Recurring.
   - On `/goals`, Planning is open and Goals has `aria-current="page"`.
2. **Groups and totals (happy path):**
   - Add "Wallet" (Cash, 250), "Main" (Current account, 1000) and "Card" (Credit card, −300), all in the same currency.
   - The `nav "Accounts"` shows the group buttons "Cash", "Current accounts" and "Credit cards", in that order.
   - Each button's name contains its exact total, and "Credit cards" shows "−".
3. **Collapse persists:**
   - Click "Cash". It goes to `aria-expanded="false"` and the Wallet link disappears.
   - After `page.reload()` the group is still closed, with no flash: check the server HTML with `page.request.get('/dashboard')` and look for the trigger's `data-state="closed"`.
   - Expand it again.
4. **Keyboard:** Tab to "Current accounts", press Space, and `aria-expanded` flips; press Enter, and it flips back.
5. **Empty state:** a new user sees "No accounts yet." and an "Add account" link. Clicking it opens the "Add account" dialog on `/accounts`. Escape closes it, and the URL has no `add`.
6. **Hide zero balances:** an account with 0 disappears after toggling the option and comes back after toggling it off.
7. **Phone (360×740):**
   - The bottom bar has five links.
   - "Planning" opens Budget, and `nav "Planning"` → Goals works.
   - Open the menu, collapse a group, then click an account. The sheet closes.
   - Open it again and click another account. The sheet closes again (the fact 7 fix).
   - The page does not scroll sideways: `document.documentElement.scrollWidth <= 360`.
8. **"≈" total:** only if the local seed has exchange rates (check how `dashboard.spec` gets them). Otherwise the unit tests cover it, and the verifier checks it by hand on staging.

**New `e2e/settings-nav.spec.ts`:**

1. `/categories`, `/tags`, `/payees` and `/data` each end at `/settings/…` with the right `h1`.
2. A signed-out visit to `/tags` goes to `/login?redirect=%2Ftags`, and after sign-in lands on `/settings/tags`.
3. `nav "Settings"` marks the current sub-page with `aria-current="page"`. "General" is not current on `/settings/tags`.
4. If Analytics ships: `/analytics` shows `h1` "Analytics", a chart and its table, and the base-currency prompt for a new user.

**`e2e/a11y.spec.ts`:** add `/settings/categories`, `/goals` (Planning section nav), `/analytics` (if built), and the dashboard with the account groups filled in. Do this at both widths and in both colour schemes. Also run axe once with the phone sheet open.

**Error case:** with the API stopped mid-session, `AppError` still renders the shell with the five items and no accounts section. Extend the existing route-error check if there is one. Otherwise a component test of `AppSidebar` without `accounts` is enough.

## Data and money

- **No schema change, no migration, no new endpoint, no ledger write.** The sidebar only reads.
- **Amounts stay TEXT decimals end to end.** `AccountDto.currentBalance` and `refCurrentBalance` come as strings. `lib/account-groups.ts` sums them with `big.js` and returns `.toFixed()` strings. `Money` / `formatMoney` round them to the currency's decimals for display. No `Number()`, `parseFloat` or `+x` touches money. The verifier greps for this.
- **Base currency:** `getSettingsFn` (`GET /api/settings`) is added to the `_app` loader, adding one parallel request per shell load. That loader already makes four. If the call fails, it returns `baseCurrencyCode: null`, and mixed-currency groups then show no total instead of a wrong one.
- **What "≈" means:** converted amounts are `refCurrentBalance`, built from the rate at each transaction's time (and recomputed by `LedgerDO.revalue()` when the base currency changes). They are not today's market value, so "≈" is the honest marker.
- **Credit limits are not in the totals yet.** When step 1.3 adds `creditLimit` to `AccountDto`, decide whether credit-card rows show available credit, as upstream's `includeCreditLimit` does. If so, extend `groupAccounts`.
- **The analytics page** reads `/api/analytics/overview`, which already uses `refAmount` and `countedTransactions`.

## Risks

- **Phase 4 P0 runs in parallel** and touches the same files: the base-currency lock (`settings.tsx`, which moves to `settings/index.tsx`) and credit limit summaries (`accounts.tsx`, `accounts-table.tsx`). Git rename detection usually carries edits across a move, but the second PR to merge must rebase and re-run e2e. Prefer merging this branch first, and tell the other implementers about the move.
- **`feat/kumo-foundation` is still being polished.** This plan only uses exports of `components/ui/*` and adds classes where they are used, so token or hover changes there do not conflict. If `sidebar.tsx` changes its exports or slot names, step 8 adjusts.
- **Step 1.2 (dashboard grid) rewrites `charts.tsx`.** The Analytics page imports `TrendChart` and `SpendingStructure`, so 1.2 must keep or replace those exports. Typecheck catches it.
- **The server-rendered collapse state may not match the browser.** If `getCookie` returns nothing in some server path, the server renders defaults and React warns about a hydration mismatch. We would notice through the console in e2e (add a `page.on('console')` check for "hydration" in `sidebar.spec.ts`) and through sidebar.spec case 3.
- **Totals can be stale for a moment** right after the base currency changes (fact 3). They are right after the next navigation. It is noticeable but harmless. Mention it in the PR.
- **"Transactions" may not fit** in a 72px bottom-bar cell at 360px in caption size. The designer checks this. The acceptance list requires no overflow and no truncation at 360px.
- **Browsers cache 301 redirects.** That is fine as long as the new URLs are final, which they are. Do not reuse `/categories` etc. for anything else.
- **Pre-existing issue, not fixed here:** `SidebarInset` renders a `<main>`, and the shell nests `<main id="main">` inside it. `variant="inset"` does not change this. If axe starts flagging it, tell the designer, because the fix is in `components/ui/sidebar.tsx`.

## DESIGN.md additions (for the designer)

Replace "Navigation" in `DESIGN.md` with:

- **Sidebar (desktop)**
  - shadcn `Sidebar variant="inset"` on `recessed`. The page sits in the inset `base` panel.
  - Order: logo; Main (Dashboard, Accounts, Transactions, Planning ▸ Budget/Goals/Recurring, Analytics); ACCOUNTS section; footer with Settings, email, Sign out.
  - The current page uses `fill`. A section with a current child (Planning, Settings) shows as current too.
- **ACCOUNTS section**
  - Header: label, options (⋯) and add (+), 32px icon controls, 44px on touch.
  - Groups: one collapsible group per account type, in a fixed order, open by default, remembered per browser.
  - Group row: chevron, plural type name (truncates), total (never truncates, caption size).
  - Account row: name (truncates), balance in its own currency (caption, `text-subtle`).
- **Group totals**
  - In the base currency.
  - "≈" before the figure when any account in the group is in another currency (converted at transaction-time rates). Screen readers hear "approximately".
  - No total when there is no base currency and the group mixes currencies.
  - Negative totals follow the Money "level" rule.
- **Row sizes:** main rows and group rows are 36px (44px touch). Sub-items are 36px (44px touch), up from shadcn's 28px.
- **Text:** group labels use a text token at 4.5:1 or better on `recessed`, never an opacity.
- **Motion:** chevron rotation 100ms, instant with reduced motion. Collapse has no height animation, or 200ms if the designer adds one.
- **Section nav (Settings, Planning)**
  - A wrapping row of ghost links above the page heading. The current one is styled like a Kumo tab, with tokens only.
  - Not shadcn `Tabs`, because each item is its own page.
- **Bottom navigation:** five destinations, the same as the sidebar's Main. Each is at least 48px tall, above the safe area. Planning opens Budget. The current one is bold in `text-brand`. Labels must fit at 360px without truncating.
- **Update the List First Rule paragraph** to say Settings now holds Categories, Tags, Payees and Import and export.

Open for the designer: the sidebar hover token (still being tuned on the foundation branch), whether zero totals show, and the bottom-bar label size.

## Acceptance

- [ ] Branch `feat/sidebar-accounts-tree` from `origin/staging` after `feat/kumo-foundation` merged; PR against `staging`.
- [ ] `nav "Main"` has exactly Dashboard, Accounts, Transactions, Planning (Budget, Goals, Recurring), Analytics. Settings is in the footer `nav "User"`.
- [ ] `/categories`, `/tags`, `/payees` and `/data` redirect (301) to `/settings/categories|tags|payees|data`. Signed-out visitors go through login first. All internal links point at the new URLs.
- [ ] Settings sub-pages have a `nav "Settings"` with `aria-current="page"` on the current one. Each keeps its own `h1`.
- [ ] Budget, Goals and Recurring keep their URLs and show `nav "Planning"`. Planning in the sidebar opens itself on those pages.
- [ ] The ACCOUNTS section groups active accounts by type, in `ACCOUNT_CATEGORIES` order, with "Other" last and accounts sorted by name.
- [ ] Group totals follow the four-row table. "≈" appears only when converted. Sums use big.js with no float (grep `Number(`, `parseFloat` in the new files).
- [ ] Group, Planning and hide-zero states survive a reload, and the server-rendered HTML already has them. No hydration warning.
- [ ] The desktop sidebar's open/closed state survives a reload (`sidebar_state`).
- [ ] The "Add account" link opens the dialog on `/accounts`. Closing it strips `add` and returns focus.
- [ ] The account form, edit panel and table show type labels, not slugs. New accounts can pick a type.
- [ ] Bottom bar: five items, at least 48px tall, Planning active on all three Planning pages, no overflow or truncation at 360px.
- [ ] The phone sheet closes after any navigation, including switching between accounts.
- [ ] Every touch target in the sidebar and section navs is at least 44px on coarse pointers.
- [ ] No raw Tailwind colours or `dark:` colour classes in changed files. No edits to `components/ui/*`. No new dependencies.
- [ ] Ctrl/Cmd+K lists every page, including the Settings sub-pages and Analytics.
- [ ] axe passes at 1280px and 375px, in light and dark, on the pages listed in Tests, including the open sheet.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test` and `pnpm -F @mt/web e2e` pass.
- [ ] `DESIGN.md` Navigation and `PARITY.md` are updated.
- [ ] If Analytics shipped: `/analytics` shows the 12-month cash flow and spending by category, each with a table, and the base-currency prompt when none is set.

## Open questions for the owner (with recommendations)

1. **Analytics now or later?** Recommended: ship a small `/analytics` page now (12-month cash flow + spending by category, existing data only), so the nav matches the demo from day one. Alternative: leave Analytics out of the nav until Phase 2 adds real analytics.
2. **What goes in the accounts options menu?** Recommended: "Hide zero balances" + "Manage accounts". Alternative: a plain link to `/accounts`, with no preferences until `feat/user-preferences`.
3. **Should "Exclude from statistics" accounts count in group totals?** Recommended: yes. The sidebar total then matches the rows shown. The dashboard's net worth keeps leaving them out.
4. **How should accounts be ordered inside a group?** Recommended: by name, as in the demo. Alternative: creation order, as on the Accounts page today.

## Design (designer)

This section fixes the look. It builds on `feat/kumo-foundation` (`DESIGN.md`, `tokens.css`, `components/ui/*`). Every colour below is a token, and every control is a shadcn component. Where it overrides a Decision above, it says so, and the summary at the end lists those overrides.

Widths below were measured in a browser with Inter, not guessed. Contrast figures were computed from the `tokens.css` values with the WCAG 2.2 formula.

### Frame

- **Width:** 20rem (320px) on desktop (owner's decision; 18rem was the first proposal). Set it on the provider: `<SidebarProvider style={{ '--sidebar-width': '20rem' }}>`, which is shadcn's own way to change it. The avatar takes 28px, and the rest goes to names. With the seed data, 18rem cut 5 of 9 account names (by 20–48px) and the "Current accounts" group label. 20rem cuts 2: "Main current account" by 8px and "USD brokerage savings" by 16px, both next to six-figure balances. The page panel is 440px wide at 768px and does not scroll sideways.
- **No icon rail.** Keep `collapsible="offcanvas"` (the default). Ctrl/Cmd+B hides the sidebar completely. A 48px rail cannot show balances, and balances are why the section exists.
  - Superseded by `docs/plans/sidebar-rail-resize.md`: the sidebar now collapses to an icon rail with account groups in popovers.
- **Inset:** `Sidebar variant="inset"`. The frame around the page is `recessed`, 8px wide (shadcn `p-2`). The page panel has 12px corners (`rounded-xl`), a 1px `line` ring and `shadow-xs`.
- **The panel stays `canvas`, not `base`.** shadcn's inset panel is `bg-card` (= `base`, white). Cards and tables are `base` too, so they would sit white on white and only their ring would show. Pass `className="min-w-0 md:peer-data-[variant=inset]:bg-background"` to `SidebarInset`. Every page then keeps the tones it has today.
- **Header inside the panel:** the sticky header gets `md:rounded-t-xl` so its top corners follow the panel. Check it while scrolling, at 1280px, in both modes.
- **Alignment:** the logo, row icons, account avatars and the user avatar all start 24px from the sidebar's left edge (8 frame + 8 group + 8 row padding). The logo link is `flex h-9 items-center px-2`.

### Order and spacing, top to bottom

| Part                 | Contents                                                     | Spacing                                     |
| -------------------- | ------------------------------------------------------------ | ------------------------------------------- |
| Header               | Logo (links to `/dashboard`)                                 | `SidebarHeader` as is                       |
| `nav "Main"`         | Dashboard · Accounts · Transactions · Planning ▸ · Analytics | 4px between rows (`SidebarMenu gap-1`)      |
| (space)              | No separator line here. The ACCOUNTS label marks the break.  | 24px (group padding + content gap)          |
| `nav "Accounts"`     | Header row, then the groups                                  | 8px between groups, 4px between rows        |
| Separator            | One `SidebarSeparator` above the footer                      | It stops scrolled rows from looking cut off |
| Footer, `nav "User"` | Settings row, user row                                       | 4px between rows                            |

Only `SidebarContent` scrolls. The header and footer stay put. With many accounts the main nav scrolls out of view. Collapsing groups is the answer; there are no sticky group headers in this step.

### Rows

Every row in the sidebar is 36px tall (`h-9`) and 44px on touch screens (`pointer-coarse:h-11`):

- main rows (already the case);
- Planning sub-items: add `h-9 pointer-coarse:h-11` to `SidebarMenuSubButton` (shadcn's is 28px);
- group triggers: add the same to `SidebarGroupLabel` (shadcn's is 32px);
- account rows (the default `SidebarMenuButton` size).

Icon buttons in the ACCOUNTS header and the footer use `Button size="icon-sm"`: 32px, 44px on touch.

**Text truncates. Amounts never do.** Each row is a flex row. The name gets `min-w-0 flex-1 truncate` and a `title` holding the full name. The amount gets `shrink-0`.

### Typography

| Element                             | Style                                                | Colour                                                             |
| ----------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------ |
| Main rows, account names, sub-items | 14px (`text-sm`), regular                            | `text-default`                                                     |
| ACCOUNTS section label              | 12px (`text-xs`), medium, `uppercase tracking-wider` | `text-subtle`                                                      |
| Group label ("Credit cards")        | 13px (`text-caption`), medium                        | `text-subtle`                                                      |
| Group total                         | 13px, medium, `tabular-nums`                         | `text-default`; zero in `text-subtle`; below zero in `text-danger` |
| Account balance                     | 13px, regular, `tabular-nums`                        | `text-subtle`; below zero in `text-danger`                         |
| User email                          | 14px, regular                                        | `text-subtle`                                                      |

- So three levels read at a glance: the section label is a small capital eyebrow, the group row is a quiet 13px header with the strongest figure (the sum), and the account rows are the 14px items.
- **Never use shadcn's `text-sidebar-foreground/70`.** Set `text-subtle` on the label (tailwind-merge drops the `/70`).
- **Contrast (light / dark), all at least 4.5:1:**
  - `text-subtle` on recessed 5.1 / 7.6, on a hovered row 4.8 / 6.8, on a current row 4.6 / 5.8;
  - `text-danger` on the same three: 5.7 / 6.8, 5.4 / 6.1, 5.1 / 5.2.

### Amounts: full figures, never compact

- **Decision: amounts in the sidebar always use `Money`, in full.** No "61.1K". Every figure goes through `formatMoney`:
  - the ISO code, then the figure: "PLN 1,234.56";
  - rounded with big.js, half-up, to the currency's decimals;
  - a true minus sign (−).
- **Why not compact:**
  - Principle 1 says an amount is "correct to the last digit".
  - The Money rule says an amount looks the same everywhere.
  - "PLN 61.1K" next to "PLN 1,234.56" breaks the tabular column.
  - The demo shows full figures only in a desktop tooltip, and a tooltip does not exist on touch.
- **The rule, step by step (`lib/account-groups.ts` and `GroupTotal`):**
  1. Sum the exact decimal strings with `new Big(a).plus(b)`, then output `.toFixed()`. Never round before adding.
  2. Pass the sum to `<Money amount={total.amount} currency={total.currency} />`. `formatMoney` rounds once, to the currency's decimals.
  3. **Approximate totals:** print `<span aria-hidden="true" className="text-subtle">≈&nbsp;</span><span className="sr-only">approximately </span>` before `Money`. The no-break space keeps "≈" with its figure. The wrapper is `inline-flex shrink-0 whitespace-nowrap`.
  4. **Zero:** test the sum with `new Big(amount).eq(0)`, never with `Number`. A zero total prints "PLN 0.00" in `text-subtle`. It carries no information, so it steps back, but it is still there, so an empty group never looks broken.
  5. **Negative:** `Money` adds "−" and `text-danger` by itself (the Level rule). Do not add a colour.
  6. **No total** (no base currency, mixed currencies): print nothing. The group's name is then just "Cash". The dashboard already asks for a base currency.
- **How much space:** at 320px a row has 272px inside its padding.
  - Account row: 20px avatar + 8px gap + name + 8px gap + balance. "PLN 19,522.43" is 95px at 13px, so the name gets about 141px.
  - Group row: chevron 16 + 8 + label + 8 + total. "≈ PLN 61,123.45" is 124px, so the label gets about 116px, and "Current accounts" (108px) fits.

### Account avatar

- **Component:** a new `components/account-avatar.tsx` holding `AccountAvatar({ id, name })`. It is shadcn `Avatar` + `AvatarFallback`, with no image.
- **Size:** `size-5` (20px), a circle. It sits where a main row has its 16px icon.
- **Letter:** the first character of the trimmed name, upper-cased with `toLocaleUpperCase('en-GB')`. Use `Array.from(name.trim())[0] ?? '?'`, so an emoji or accented letter is not cut in half. One letter only: two do not fit 20px at 12px.
- **Text:** `text-xs font-medium text-strong`.
- **Colour:** `bg-chart-N/25`, where N is 1 to 6.
  - DESIGN.md already reserves the categorical chart colours "for series that mean nothing on their own, such as categories and accounts".
  - At 25% they are a quiet tint, not a solid disc. Colour stays rare.
  - Pick N from the account id, so it never changes when accounts are added or renamed: `1 + (sum of the id's UTF-16 code units) % 6`. The result is the same on the server and in the browser, so there is no hydration mismatch.
  - Keep the six classes as literal strings in an array (`'bg-chart-1/25'`, …), so Tailwind finds them.
- **Contrast:** the `text-strong` letter on every tint and every row background is at least 12:1 in light mode and 7.3:1 in dark mode (worst case: `chart-2` on a current row).
- **Hidden from screen readers:** `aria-hidden="true"` on `Avatar`. Otherwise the link would be named "M Main current account …".
- Two accounts may share a colour. That is fine, because the name sits right next to it. The colour helps scanning; it does not identify the account.

### States

The Half Fill Hover Rule applies to every row and icon button in the sidebar:

- hover is `fill` at 50% (`hover:bg-sidebar-accent/50`);
- the current item is full `fill` (`data-[active=true]`), medium weight.

| Item                                 | Current                                                             | Notes                                                                           |
| ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Main row                             | `fill`, medium, icon `text-brand` (as now)                          |                                                                                 |
| Planning, closed, on a Planning page | Same as a main row, plus `aria-current="true"`                      | `isActive={onPlanningPage && !open}`                                            |
| Planning, open, on a Planning page   | No fill. Icon `text-brand`, medium weight                           | The sub-item carries the fill. Two filled rows stacked would read as two pages. |
| Planning sub-item                    | `fill`, medium                                                      | No icons in sub-items (see below)                                               |
| Group trigger                        | Never current                                                       | Hover only                                                                      |
| Account row                          | `fill`, medium name                                                 | The avatar and balance colours do not change                                    |
| Settings (footer)                    | `fill`, medium, icon `text-brand`, on `/settings` and `/settings/*` |                                                                                 |

- **Fix shadcn's open-trigger hover.** `sidebarMenuButtonVariants` has `data-[state=open]:hover:bg-sidebar-accent`, so an open Planning trigger turns full `fill` on hover and looks current. Add `data-[state=open]:hover:bg-sidebar-accent/50` on the Planning button.
- **Ghost icon buttons in the sidebar:** the default ghost hover is `tint`. In light mode `tint` (97%) on `recessed` (96%) is almost invisible. Add `hover:bg-sidebar-accent/50 data-[state=open]:bg-sidebar-accent/50` to the options, add and sign-out buttons.
- **Focus:** a 3px `focus` ring on every sidebar control. **Gap on the foundation branch:** `components/ui/sidebar.tsx` still draws `focus-visible:ring-2` on menu buttons, sub-buttons and group labels. The other primitives use `ring-[3px]`. See "Overrides" below.
- **Pressed:** shadcn's `active:bg-sidebar-accent` stays.
- **Sub-items have no icons.** They are indented on shadcn's `border-l` line, and the line marks them as children. With icons they would look like main items. Budget, Goals and Recurring keep their icons in `MAIN_NAV` data, for the command palette.

### Disclosure (Planning and groups)

- **Planning:** `ChevronRight` at the end of the row (`ml-auto`), as in shadcn sidebar-07. The row's own icon fills the start.
- **Groups:** `ChevronRight` at the start. A group row has no icon, so the chevron leads it and lines up with the avatars below.
- **Both:**
  - the chevron is `size-4 text-subtle`, `aria-hidden`;
  - it rotates 90° when open: `group-data-[state=open]/collapsible:rotate-90 motion-safe:transition-transform` (100ms, the default duration);
  - with reduced motion it turns instantly.
- **Content:** no height animation. Radix unmounts closed content, and it appears and disappears at once. Calm, and nothing to tune.
- **A closed group still shows its total.** That is the point: closing a group keeps the sum in view.

### ACCOUNTS section

**Header row:** `flex h-8 items-center gap-1 pointer-coarse:h-11`.

- `SidebarGroupLabel aria-hidden="true"`: "Accounts" (the eyebrow style above), `flex-1`.
- Options: `DropdownMenu` → `Button variant="ghost" size="icon-sm"` with `Ellipsis`, named "Account list options". `Ellipsis` is the same glyph as the row "…" menus.
  - Menu, `align="end"`: `DropdownMenuCheckboxItem` "Hide zero balances", a separator, then `DropdownMenuItem asChild` → `Link` "Manage accounts".
- Add: `Button asChild variant="ghost" size="icon-sm"` → `Link to="/accounts" search={{ add: true }}` with `Plus`, named "Add account".
- Both icon buttons get a shadcn `Tooltip` with their name (desktop hover and focus).

**Group:**

- The outer accounts `SidebarGroup` keeps its padding.
- Each per-type `SidebarGroup` gets `className="p-0"`. The groups sit in a `flex flex-col gap-2` container, so groups are 8px apart and rows 4px apart.
- Trigger classes: `h-9 w-full gap-2 px-2 text-caption font-medium text-subtle hover:bg-sidebar-accent/50 focus-visible:ring-[3px] pointer-coarse:h-11`.
- Inside the trigger: chevron, label `min-w-0 flex-1 truncate text-left`, then `GroupTotal`.

**Account row:**

- `SidebarMenuButton asChild isActive={…}` → `Link` with `gap-2`: `AccountAvatar`, name (`min-w-0 flex-1 truncate`, `title`), then the balance in a `div className="shrink-0 text-caption text-subtle"` around `Money`.
- The `div` is needed because shadcn truncates the button's last `span`.
- No extra indent: the 20px avatar already steps the name 12px past the group label.
- **Accessible name:** "Main current account PLN 19,522.43", the name then the balance.

**Hidden zero balances** (overrides the plan's "Show them"):

- When "Hide zero balances" is on and hides at least one account, the section ends with one row:
  - a ghost `Button size="sm"`, full width, left-aligned, `text-caption text-subtle hover:bg-sidebar-accent/50`;
  - reading "Show 2 zero-balance accounts" ("Show 1 zero-balance account" for one);
  - clicking it turns the option off.
- **Why:** someone who forgot the option is on must still see that accounts are hidden (Principle 3, honest states).
- **When the option hides every account,** the same row follows the sentence "Every account has a zero balance." in `text-caption text-subtle`, `px-2`.
- `groupAccounts` must return `hiddenCount` (see FOR IMPLEMENTER).

**No active accounts:**

- The sentence is "Your accounts show up here." followed by the link "Add an account" (`text-link`, underlined, in the same sentence), in `text-caption text-subtle`, `px-2`.
- **Not "No accounts yet."** `e2e/auth.spec.ts:14` checks `getByText('No accounts yet.')` on the Accounts page. A second match in the sidebar fails Playwright's strict mode. This is also why the sidebar says "None yet." today.
- "Add an account" does not match the e2e name "Add account" by substring, so `addAccount` and the header link stay unambiguous.

**Loading:** none. The accounts come with the shell loader, so server rendering already includes them. After a save, `router.invalidate()` swaps the figures in place, and `RouteProgress` shows the wait. No skeleton is needed.

**Load failure:** the section is left out (as now).

### Footer

- **Settings:** a `SidebarMenuButton` row with the `Settings` icon. It is current on `/settings` and `/settings/*`.
- **User row:** not a link, so a `div className="flex h-9 items-center gap-2 px-2 pointer-coarse:h-11"`. It holds:
  - a neutral `Avatar` (`size-5`, `bg-fill text-xs font-medium text-default`, the email's first letter, `aria-hidden`);
  - the email (`min-w-0 flex-1 truncate text-sm text-subtle`, `title`);
  - a ghost `Button size="icon-sm"` with `LogOut`, named "Sign out", with a tooltip.
- **Why not a dropdown user menu:** its only item would be "Sign out". That adds a click and changes nothing. When `feat/user-preferences` brings real items (theme, language), turn this row into a shadcn `DropdownMenu` (the sidebar-07 NavUser pattern).
- Keeping a visible "Sign out" button also keeps `auth.spec.ts` (`button "Sign out"`, `getByText(email)`) valid.
- It replaces today's full-width outline button. That was the loudest control in the sidebar, for the least frequent action.

### Section nav (Settings and Planning pages)

**Decision: fill pills, not Kumo segmented tabs.** Segmented tabs need one row. "General · Categories · Tags · Payees · Import and export" is about 450px and wraps at 375px. A segmented track that wraps looks broken. Pills wrap cleanly, and they use the same "current = `fill`" rule as the sidebar.

- `<nav aria-label="Settings"><ul className="flex flex-wrap gap-1">`.
- Each link is `Button asChild variant="ghost" size="sm"` (32px, 44px on touch) with `hover:bg-fill/50 aria-[current=page]:bg-fill aria-[current=page]:font-medium`. Only `Link`'s `aria-current="page"` drives the style, so the style and the screen-reader state cannot drift.
- Rounded `md` (0.5rem), like controls, not `full`, so pills never look like filter chips.
- **Placement:** directly above the page header row, 12px above the `h1`. Pills start at the content edge.
- No icons.
- Planning pages: Budget · Goals · Recurring, the same component.

### Bottom navigation (below 768px)

These are measured widths of the five labels in Inter:

| Label        | 13px regular | 13px semibold | 12px regular | 12px semibold |
| ------------ | ------------ | ------------- | ------------ | ------------- |
| Dashboard    | 67.1         | 68.6          | 61.9         | 63.3          |
| Accounts     | 58.0         | 59.9          | 53.5         | 55.3          |
| Transactions | 78.9         | 81.5          | 72.8         | 75.2          |
| Planning     | 52.9         | 54.7          | 48.8         | 50.5          |
| Analytics    | 56.4         | 59.0          | 52.0         | 54.4          |

- **Equal columns fail at both sizes.** At 360px a `grid-cols-5` cell is 72px, and "Transactions" is wider at 13px and at 12px. The plan's "no truncation at 360px" cannot hold with `grid-cols-5`.
- **Decision:**
  - `flex` instead of `grid`. Each link is `flex-auto`: it starts at its label's width and shares the spare space equally. The whole bar stays tappable, with no dead gaps.
  - Labels are 12px (`text-xs`) and `whitespace-nowrap`. The five bold widths add up to 299px. That leaves about 6px on each side of each label at 360px, and about 2px at 320px, the WCAG reflow width. At 13px the bar would not fit at 320px.
  - **Bold does not shift the bar.** The current label is semibold. Reserve its width: stack an invisible semibold copy under the label (`grid` with both in `col-start-1 row-start-1`, the copy `invisible font-semibold`, `aria-hidden`). Every item is then always as wide as its bold self.
- **Order:** Dashboard · Accounts · Transactions · Planning · Analytics, as in the sidebar. Transactions, the most used, lands in the middle, under the thumb.
- **Icons:** `size-5`, as now: `LayoutDashboard`, `Wallet`, `ArrowLeftRight`, `CalendarRange`, `ChartColumn`.
- **Current:** `font-semibold text-brand`, icon included. Planning is current on `/budget`, `/goals` and `/recurring`, with `aria-current="true"`.
- **Unchanged:** `min-h-12` (48px), `bg-background`, `border-t`, the safe-area padding.

### Phone sheet

- 18rem (shadcn's mobile width, narrower than desktop so a 320px phone keeps a strip of page beside it), the same tree as desktop, every row 44px.
- `SidebarContent` scrolls. The footer stays pinned above the home indicator.
- The sheet closes on any navigation (`location.href`, fact 7).
- Collapse state is shared with desktop through the same cookie.

### Light and dark

- No `dark:` classes. Every colour above is a `light-dark()` token, so both modes come for free.
- Dark mode checks to make on screenshots:
  - The hovered row (`fill`/2 ≈ #191919) is visible on recessed #0b0b0b.
  - The current row (#262626) is visible too.
  - The inset panel (canvas #030303) reads as a window in the recessed frame. This works because the 1px `line` ring (#333333) draws the edge.
  - Avatar tints stay distinct. `chart-2` is the darker `#eeb720` in dark mode.

### Analytics page

It uses the standard page shape:

- `h1` "Analytics" with `MonthNav` on the right;
- a LayerCard "Cash flow, last 12 months" with `TrendChart` and its table;
- a LayerCard "Spending by category in <month>" with `SpendingStructure` and its table;
- `grid-cols-1`, one card per row, so the 12-month chart gets the width;
- the same base-currency empty state as the dashboard.

No new components.

### Checks for this section

- Screenshots at 375px and 1280px, light and dark, of:
  - the dashboard with four groups (one closed, one approximate, one negative, one zero);
  - the open phone sheet;
  - `/settings/tags`;
  - `/goals`.
- At 320px and 360px, the bottom bar and the Settings section nav do not scroll sideways (`scrollWidth <= innerWidth`).
- Keyboard: Tab through the whole sidebar and see a 3px ring on every stop, including the group triggers and the header icon buttons.
- axe: no `color-contrast` failures in the sidebar in either mode.

### DESIGN.md additions (replaces the list above)

Replace "Navigation" with:

- **Sidebar**
  - shadcn `Sidebar variant="inset"`, 20rem wide on desktop, so account names fit next to their balances; the phone sheet keeps shadcn's 18rem. No icon rail: Ctrl/Cmd+B hides it.
  - The frame is `recessed`. The page panel stays `canvas` (not shadcn's `base`), rounded 0.75rem, with a `line` ring and `shadow-xs`.
  - Order: logo; Main (Dashboard, Accounts, Transactions, Planning ▸ Budget/Goals/Recurring, Analytics); ACCOUNTS; a separator; footer with Settings and the user row.
  - Rows are 36px (44px on touch), sub-items and group triggers included.
  - Half Fill Hover Rule on every row and sidebar icon button, also on an open Planning trigger.
  - The current page is `fill`, medium, with its icon in `brand`. A section whose child is current (Planning, Settings): its trigger is `fill` while closed; while open, only its icon is `brand` and the child carries the fill.
  - Sub-items have no icons.
  - Focus ring 3px.
- **ACCOUNTS section**
  - Section label: 12px, medium, uppercase, `tracking-wider`, `text-subtle`.
  - Header controls: "…" options and "+" add, ghost `icon-sm`, with tooltips.
  - One collapsible group per account type, in `ACCOUNT_CATEGORIES` order, open by default, remembered per browser.
  - Group row: a leading chevron (rotates 90°, 100ms, instant with reduced motion); the plural type name in 13px medium `text-subtle` (truncates); the total in 13px medium tabular `text-default` (never truncates).
  - Account row: `AccountAvatar`, the name in 14px (truncates, `title`), the balance in 13px `text-subtle` through `Money`.
  - Empty: "Your accounts show up here. Add an account". Hidden zeros: "Show N zero-balance accounts".
- **Group totals**
  - Always full figures through `Money`. Never compact ("61.1K").
  - Sum exact decimals with big.js, and round once, in `formatMoney`.
  - "≈" (`text-subtle`, no-break space) before the figure when any account was converted. Screen readers hear "approximately".
  - A zero total is shown in `text-subtle`. No total when there is no base currency and the group mixes currencies.
  - Negative totals follow the Money Level rule.
- **Account avatar** (new component, `components/account-avatar.tsx`)
  - shadcn `Avatar`, 20px, one upper-case letter in `text-xs font-medium text-strong`, on `bg-chart-N/25`.
  - N = 1 + (sum of the account id's UTF-16 code units mod 6).
  - Always `aria-hidden`. Colour helps scanning; it never identifies an account.
  - Reuse it wherever an account is listed.
- **Section nav (Settings, Planning)**
  - A wrapping row of ghost `sm` links above the page heading. Hover is `fill` at 50%. The current link (`aria-current="page"`) is `fill`, medium.
  - Not shadcn `Tabs`, because each item is its own page. Not a segmented track, because it must wrap.
- **Bottom navigation**
  - The same five destinations as the sidebar's Main.
  - A flex row of `flex-auto` items, at least 48px tall, above the safe area.
  - Labels are 12px and never wrap. The width of the bold current label is reserved, so nothing shifts.
  - The current item is semibold `text-brand`, icon included. Planning is current on all three Planning pages.
  - Fits at 320px.
- **Typography → One Scale Rule:** add "the sidebar section label and bottom-bar labels" to the list of things that stay at 12px (`text-xs`). Change "Bottom navigation … Labels are 13px" accordingly.
- **Update the List First Rule paragraph** to say Settings now holds Categories, Tags, Payees and Import and export.

### Overrides of the plan above, and why

1. **Empty text:** "Your accounts show up here." instead of "No accounts yet.", to avoid a strict-mode clash in `auth.spec.ts:14`.
2. **Hidden zeros:** "Show N zero-balance accounts", shown whenever accounts are hidden, not only when all are. `groupAccounts` returns `hiddenCount`.
3. **Bottom bar:** a flex row with `flex-auto` items and 12px labels instead of `grid-cols-5` at 13px. Measured: equal columns cannot fit "Transactions" at 360px.
4. **Footer:** a user row with a "Sign out" icon button instead of a dropdown user menu or the outline button. `auth.spec.ts` needs no change.
5. **Section nav:** fill pills instead of Kumo-style tabs, because they must wrap.
6. **Zero totals** show, but in `text-subtle`.
7. **No separator** between Main and ACCOUNTS; one above the footer.
8. **Sub-items** render without icons.
9. **Not in the plan before:** sidebar width 20rem on desktop; the inset panel stays `canvas`; `AccountAvatar`.
10. **Focus ring:** `components/ui/sidebar.tsx` on `feat/kumo-foundation` draws a 2px ring on menu buttons, sub-buttons and group labels. CLAUDE.md lists "focus ring strength" as a marked deviation in `components/ui`, so the right fix is there: `ring-2` → `ring-[3px]`, marked, before kumo-foundation merges. If it merges without it, this branch adds `focus-visible:ring-[3px]` to every sidebar control at the use site. "No edits to `components/ui/*`" still holds.

## Owner decisions

1. **Analytics:** ship a small `/analytics` page now, from existing data: the 12-month cash flow and spending by category, each chart with a table.
2. **Accounts options menu:** "Hide zero balances" and "Manage accounts".
3. **Excluded-from-statistics accounts** count in group totals. The dashboard's net worth still leaves them out.
4. **Order within a group:** by name.
5. **Where the "Design (designer)" section disagrees with the earlier text, the designer section wins:**
   - the sidebar is 20rem wide on desktop (18rem as a phone sheet), with no icon rail;
   - the bottom bar is a flex row with 12px labels that fits at 320px;
   - "Show N zero-balance accounts" appears whenever any account is hidden, and `groupAccounts` returns `hiddenCount`;
   - the footer has a "Sign out" icon button, not a user menu;
   - the empty text does not collide with `e2e/auth.spec.ts:14` (strict-mode `getByText`);
   - amounts are full figures through `Money` (never "61.1K"), with "≈" when converted, read as "approximately";
   - `AccountAvatar` is built on shadcn `Avatar`, with `bg-chart-N/25` picked from the account id;
   - the Half Fill Hover Rule applies, including `data-[state=open]:hover:bg-sidebar-accent/50` on the Planning button and `hover:bg-sidebar-accent/50` on ghost icon buttons;
   - `GroupTotal` checks zero with `new Big(amount).eq(0)`.
6. **Focus ring:** `components/ui/sidebar.tsx` already draws a 3px ring on staging (#69). Verify only.
7. **DESIGN.md:** the designer section's additions go into this branch.
