# Sidebar: footer, privacy and the current-account pill (Part A)

| Part | Branch                        | Cut from         | PR into   | Plan file                              |
| ---- | ----------------------------- | ---------------- | --------- | -------------------------------------- |
| A    | `feat/sidebar-footer-privacy` | `origin/staging` | `staging` | `docs/plans/sidebar-footer-privacy.md` |

Part B (drag to resize and the icon rail) is a separate PR, planned in `docs/plans/sidebar-rail-resize.md`. It starts from `staging` after this PR merges. Nothing in this plan depends on Part B.

## Goal

This is the second round of sidebar work. The accounts tree (PR #76) is merged into `staging`. This PR adds:

- **Hide amounts.** An eye button in the sidebar footer hides every amount in the app and shows "••••" instead. The choice is saved in the `mt_sidebar` cookie, so the server already renders masked amounts on first paint. Useful when sharing a screen.
- **User menu.** The avatar, the email and a chevron open a menu with "Sign out". This replaces the one-click sign-out icon.
- **Expand or collapse all account groups.** The "Accounts" label becomes a button that opens or closes every group at once.
- **Type icons.** Each account group row gets an icon for its type.
- **A fix from the PR #76 review.** On Transactions filtered to one account, when that account's row is hidden (its group is closed, or "Hide zero balances" hides it), no item in the sidebar shows the current-page pill. After this PR, Transactions takes the pill whenever the account's row is not on screen. `DESIGN.md` gets the matching wording.
- **Nav growth rule** in `DESIGN.md`: a nav section gets sub-items only when it has 2 or more real pages.

Phones (below 768px) keep today's sheet and bottom bar. The footer changes show in the phone sheet too.

## Constraints

- **Money:** amounts are TEXT decimal strings handled with big.js, never JS floats. Never call `Number()` or `parseFloat` on money. Masking changes only what `Money` prints; it never touches `formatMoney`, `negate` or big.js maths.
- **Ledger:** nothing in this PR writes money. No schema, migration, API or `LedgerDO` change.
- **Colour:** semantic tokens only (the list is in "Design: shared rules"). No Tailwind palette classes (`text-gray-500`, `bg-black/50`), no `dark:` colour classes, no hex values or colour functions in TSX. `apps/web/test/colour-rules.test.ts` enforces this.
- **shadcn only.** No file in `apps/web/src/components/ui/` changes. Every shadcn adjustment is a class at the place we use the component.
- **Comments** describe the current code, not its history.
- **Checks:** every commit passes `pnpm -F @mt/web exec tsc --noEmit && pnpm -F @mt/web test`. Before the PR: `pnpm format:check && pnpm typecheck && pnpm test`, then `pnpm -F @mt/web e2e`.
- Work on `feat/sidebar-footer-privacy`, open a PR into `staging`, do not push to `main`.

## Before you start

- All paths are under `apps/web/` unless noted.
- Read `src/components/app-sidebar.tsx`, `src/components/sidebar-accounts.tsx` and `src/components/sidebar-parts.tsx` first. The raised pill (`CURRENT_PILL`), the `sidebar-current` and `sidebar-current-edge` tokens and `SidebarTip` live in `sidebar-parts.tsx` and stay as they are. (`PageDataError` is in `src/components/route-status.tsx`; this PR does not touch it.)
- Unit tests in `apps/web` run in vitest with **jsdom** (`vitest.config.ts`), not the workers pool. `test/setup.ts` already stubs `matchMedia`, `ResizeObserver` and pointer capture.
- Write the tests in each commit before the code.
- Where "Design" below disagrees with an earlier section on looks, the design section wins. Behaviour and accessibility stay as the earlier sections say.

### Facts found on `origin/staging` (they shape the plan)

1. **The pill bug.** `MainNav` (`app-sidebar.tsx:112`) gets `accountIds` = every _active_ account. It marks Transactions as a section (no pill) whenever the filtered account is in that list. It does not know whether the row is on screen. The row is not on screen when its group is in `closedGroups`, or when `hideZero` drops it. Both states live inside `AccountsSection` (`sidebar-accounts.tsx:134-135`), a sibling of `MainNav`, so `MainNav` cannot see them.
2. **`src/lib/transfers.ts:49` calls `formatMoney`.** It builds transfer names that hold an amount: row-action names ("Edit transfer USD 2,340.10 from Main to Card") and the visible delete-dialog title ("Delete the transfer of USD 2,340.10 from Main to Card?"). This code arrived with PR #70, after the first draft of this plan. Step 7 masks it (see A4).
3. `ICON_BUTTON` is still a private constant in `sidebar-accounts.tsx:32`.
4. The "Sign out" unit tests are at `test/sidebar.test.tsx:134` and `:151`. The e2e sign-out click is at `e2e/auth.spec.ts:17`. `watchHydration` is a local function in `e2e/sidebar.spec.ts:25`.
5. `e2e/a11y.spec.ts` on staging still has one combined test, "app pages and the New transaction dialog…". Commit `98331cd` (splits it into one test per page) is on `origin/feat/sidebar-accounts-tree` but not in `staging`. If it reaches `staging` before step 8, add the new axe checks as their own tests in the same style.
6. `test/colour-rules.test.ts` reads source files with `readdirSync` and `readFileSync`. The new guard test does the same, so both tests scan files the same way.
7. Every lucide icon named below exists in our `lucide-react` (1.85.0).

## Decisions

### Settled by the owner

1. **Two PRs.** This one (Part A) first; Part B (resize, icon rail, "Sidebar width" options) after it merges.
2. **Expand/collapse-all name.** The button is named "Accounts, collapse all groups" or "Accounts, expand all groups". The name starts with the visible word "Accounts", as WCAG 2.5.3 (Label in Name) asks.
3. **Accounts in the rail (Part B).** One icon button per account group, each with its own popover. Part A prepares for it by moving the account rows into their own component.
4. **Adjust balance panel.** While amounts are hidden, the "Current balance: …" sentence is left out entirely.

Earlier decisions, still in force:

- Keep grouping by account type, full-figure totals (never compact), our phone bottom bar, and nav sections that open on their own (not an accordion).
- The current page is the raised pill from PR #76.
- Hide amounts uses a new key in `mt_sidebar`, so the server renders the masked state.
- The footer user menu holds "Sign out" in the danger colour. There is no third footer button.
- Settings stays a sidebar row. "Account details" and "Help" come later; no dead links now.

### Designer decisions (the owner may overrule)

- **Type icons:** four swaps from the first draft. `Vault` looks like a boxed "×" at 16px, `CircleMinus` like a "remove" button, `ShieldCheck` like "verified", and `CircleDollarSign` shows a dollar in a multi-currency app.
- **Budget's "Assigned" field** shows a saved amount even when nobody is editing it. While amounts are hidden, that cell shows the masked amount and no field. Without this, the Budget page would show a full column of figures.
- **"Left to assign"** in the splits editor stays visible. The fields right next to it already show the amounts, and the user needs that figure to finish the split.
- **No extra styling on "••••":** no letter spacing and no minimum width.

### Planner decisions (the owner may overrule)

- **Pill fix:** Transactions takes the pill whenever the filtered account's row is not on screen. The other option, putting the pill on a closed group's row (as Planning does), would still leave the "Hide zero balances" case without a pill, so it needs the Transactions fallback anyway. One rule is easier to learn and to test. Part B's rail group buttons follow their own rule (see its plan).
- **Transfer names while amounts are hidden** leave out the amount: "Delete the transfer from Main current account to Credit card?", "Edit transfer sent from Main current account". Otherwise the delete dialog would print a figure on screen while amounts are hidden.

## What to build

### A0. The current-account pill (review fix)

- **Rule:** on `/transactions?accountId=…`, the account row carries the pill and `aria-current="page"` **only while that row is on screen**. If the row is not on screen, Transactions carries the pill and `aria-current="page"`, as it already does for an archived account.
- "On screen" means: the account is active, its group is shown (after "Hide zero balances") and the group is open.
- **How:**
  - New pure helper in `src/lib/account-groups.ts`: `shownAccountIds(groups: AccountGroup[], closedGroups: readonly string[]): string[]`. It returns the ids of accounts in groups that are not closed. `groups` already has hidden zero rows removed.
  - Lift `closedGroups` and `hideZero` from `AccountsSection` into `AppSidebar`. `AppSidebar` holds both `useState`s (seeded from `sidebarState`), and their change functions, which also call `updateSidebarCookie`.
  - `AppSidebar` calls `groupAccounts` once (when `accounts` is set) and passes `groups` and `hiddenCount` to `AccountsSection`, with `closedGroups`, `hideZero` and the two change functions. `AccountsSection` no longer calls `groupAccounts` or reads `sidebarState`.
  - `MainNav`'s prop `accountIds` becomes `shownAccountIds`. Update its doc comment: "the accounts whose row is on screen".
  - `AccountsSection` keeps the "Show N zero-balance accounts" focus logic; its effect now depends on the `hideZero` prop.
- No change for the server: both states come from the cookie, so the server HTML already has the pill in the right place.
- The pill moves at once when the user closes or opens the group, or switches "Hide zero balances". Focus does not move.

### A1. Type icons on group rows

- New file `src/lib/account-group-icons.ts` maps every group key (`ACCOUNT_CATEGORIES` plus `'other'`, the `AccountGroupKey` type from `lib/account-groups.ts`) to one lucide icon: `ACCOUNT_GROUP_ICONS: Record<AccountGroupKey, LucideIcon>`.

  | Key               | Icon                | Why                                                        |
  | ----------------- | ------------------- | ---------------------------------------------------------- |
  | `general`         | `Layers`            | a plain stack; no currency symbol                          |
  | `cash`            | `Banknote`          |                                                            |
  | `current-account` | `Landmark`          | a bank                                                     |
  | `credit-card`     | `CreditCard`        |                                                            |
  | `saving`          | `Coins`             | `PiggyBank` is Budget's; `Vault` reads as "×"              |
  | `bonus`           | `Gift`              |                                                            |
  | `insurance`       | `Umbrella`          | `ShieldCheck` reads as "verified"                          |
  | `investment`      | `TrendingUp`        |                                                            |
  | `loan`            | `HandCoins`         |                                                            |
  | `overdraft`       | `BanknoteArrowDown` | money below zero; `CircleMinus` reads as a "remove" button |
  | `crypto`          | `Bitcoin`           |                                                            |
  | `vehicle`         | `Car`               |                                                            |
  | `other`           | `Shapes`            |                                                            |

- Rules (the test checks them):
  - every key has an icon, and no two keys share one;
  - no icon from `MAIN_NAV`, `PLANNING_LINKS` or `SETTINGS_ICON` (`lib/navigation.ts`), so `Wallet` and `PiggyBank` are out;
  - no icon that a sidebar control uses: `ChevronRight`, `ChevronUp`, `ChevronsUpDown`, `Ellipsis`, `Plus`, `Eye`, `EyeOff`, `LogOut`, `UserRound`. The test keeps this list as a constant.
  - In Part B's rail an icon is the only visible clue, so it must not look like a nav item or a control.
- On the group row (`AccountGroupItem`) the icon sits after the chevron, `aria-hidden="true"`, in `text-subtle`. The row's accessible name does not change.

### A2. Expand or collapse all account groups

- The "Accounts" label in `AccountsSection` (`sidebar-accounts.tsx:189-194`) becomes a `button` through `SidebarGroupLabel asChild`. Its visible text stays "Accounts" (shown uppercase), with a small `ChevronsUpDown` icon after it.
- **Which groups count:** the groups shown right now (`groups`, so after "Hide zero balances").
- **State:** "any open" means at least one shown group is open.
  - Any open: the name is "Accounts, collapse all groups", `aria-expanded="true"`. A click closes every shown group.
  - None open: the name is "Accounts, expand all groups", `aria-expanded="false"`. A click opens every group (`closedGroups` becomes `[]`).
- **How the name is built:** an `aria-label` made from the same constant as the visible `<span>Accounts</span>` plus ", collapse all groups" (or ", expand all groups"), so the name always starts with the visible word (WCAG 2.5.3). Both endings live in one constant. Not a visually hidden span: Chrome reads it as a separate block, so the name comes out as "Accounts , collapse all groups".
- `aria-controls` points at the group list: `SidebarGroupContent` gets an id from `useId`.
- One click makes **one** `updateSidebarCookie({ closedGroups })` call.
- With no shown groups (no accounts, or all hidden as zero) the label stays plain text with `aria-hidden="true"`, as today. No disabled button.
- The label row stays 32px (44px on touch).
- Closing all groups also moves the pill to Transactions when the user is on an account's page (A0).

### A3. Footer user menu

- New `src/components/user-menu.tsx` with `UserMenu({ email }: { email?: string })`. It replaces the avatar, email and "Sign out" row in `UserNav` (`app-sidebar.tsx:194-224`). The Settings row above it does not change.
- **Trigger:** a `SidebarMenuButton` in its own `SidebarMenu` / `SidebarMenuItem`, so Part B's rail styles it like the other rail buttons and it gets shadcn's `tooltip` prop.
  - Content: the avatar (as today, `aria-hidden`), the email (truncates, `title`), then a `ChevronUp` icon (`aria-hidden`, `ml-auto`). The menu opens above the trigger, so the chevron points that way.
  - Accessible name: an `aria-label` of the email, then ", account menu". So the name is "ana@example.com, account menu"; the visible text comes first (WCAG 2.5.3). An `aria-label` rather than a visually hidden span, for the same reason as in A2.
  - Without an email (shell error with no session): a `UserRound` icon, the visible word "Account", and the `aria-label` "Account menu".
  - Radix adds `aria-haspopup="menu"` and `aria-expanded`.
- **Menu** (`DropdownMenu modal={false}`, as in `RowActions`), opening `side="top" align="start"`. A modal menu hides the rest of the page with `aria-hidden` while its links stay focusable, which fails axe `aria-hidden-focus`.
  1. `DropdownMenuLabel`: the full email, regular weight. It wraps instead of truncating, so a long address can be read in full.
  2. `DropdownMenuSeparator`.
  3. `DropdownMenuItem variant="destructive"` "Sign out" with the `LogOut` icon. `onSelect` runs today's sign-out code, moved from `UserNav` unchanged (`authClient.signOut()`, `router.invalidate()`, navigate to `/login`).
  - Without an email: only "Sign out" (no label, no separator).
- No "Account details", "Help" or "Community" items.
- **Footer layout (desktop and phone sheet):** the Settings row; then one row with the user menu trigger (`flex-1`) and the Hide amounts button after it.

### A4. Hide amounts

**Control**

- `HideAmountsButton`: a ghost `icon-sm` button (32px, 44px on touch) with a tooltip, in the footer after the user menu.
- Its name and tooltip say what a click will do. The icon shows the current state:
  - amounts shown: "Hide amounts", `Eye` icon;
  - amounts hidden: "Show amounts", `EyeOff` icon.
- No `aria-pressed`. The name already carries the state; a pressed state with a changing name would be read twice.
- It is in the phone sheet's footer too.

**State**

- New key `ha:<0|1>` in `mt_sidebar`. `SidebarState` gains `amountsHidden: boolean` (default `false`). `parseSidebarCookie` reads `ha` like `hz`; `serializeSidebarCookie` writes it; `updateSidebarCookie` accepts it.
- New file `src/components/hide-amounts.tsx`:
  - `HideAmountsProvider({ initialHidden, children })` holds the state. A change writes `updateSidebarCookie({ amountsHidden })`.
  - `useHideAmounts(): { hidden: boolean; setHidden(next: boolean): void }`.
  - `useAmountsHidden(): boolean`, a shortcut for `Money`, `GroupTotal`, the balance panel, the Budget table and the transfer names.
  - Outside a provider (sign-in pages), `hidden` is `false` and `setHidden` does nothing.
  - `AmountsShown({ children })`: a provider fixed at `hidden: false`, for a figure the user is working with in an editor. Used once, around "Left to assign" in `splits-editor.tsx`. Nothing else may use it; the guard test enforces this.
  - `HideAmountsButton`.
- `src/routes/_app.tsx`: `Shell` wraps everything it returns (outside `NewTransactionProvider`) in `<HideAmountsProvider initialHidden={sidebarState.amountsHidden}>`.
- `AppError` (`_app.tsx:69`) reads the real cookie with `readSidebarState()` instead of `DEFAULT_SIDEBAR_STATE`, and falls back to the default if that throws. Otherwise a shell error would show amounts to someone who hid them.

**Masked output, in `Money`** (`src/components/money.tsx`)

```text
<span data-slot="money" data-masked="" className={cn('whitespace-nowrap tabular-nums', className, 'text-subtle')}>
  <span aria-hidden="true">••••</span>
  <span className="sr-only">amount hidden</span>
</span>
```

- Four U+2022 bullets. Screen readers hear "amount hidden".
- No sign, no currency code, no red or green. `text-subtle` comes last, so `cn` (tailwind-merge) drops any colour class from `flow`, `change`, a negative level or the caller's `className`. Layout classes from the caller (`text-right`, `min-w-24`) stay.
- `formatMoney` is not called while masked, so no figure reaches the DOM, a `title` or an `aria-label`.
- `GroupTotal` (`sidebar-accounts.tsx:38`) leaves out the "≈" and its sr-only "approximately" while masked.

**Covered**

- Every `Money` (9 files today). They need no change.
- `src/components/account-panels.tsx:125`, the "Adjust balance" panel (owner decision 4):
  - amounts shown: "Current balance: `<Money>`. The difference is recorded as an income or expense transaction." `Money` replaces `formatMoney`. Side effect: a negative balance there turns red, which follows the Money Level rule.
  - amounts hidden: the sentence starts at "The difference is recorded…". The "Current balance" part is left out, not masked. The "New balance" field still holds the balance, because the user opened this panel to edit it.
- `src/components/charts.tsx:140`: the trend tooltip prints `<Money amount=… currency={currency} />` instead of `formatMoney`. Recharts renders the tooltip inside our React tree, so it sees the context. Export the formatter as `trendTooltipFormatter(currency)` so the test can use it.
- `src/components/budget-view.tsx:269-297`, the "Assigned" cell (designer decision):
  - amounts shown: the inline form (field and "Set" button), as today;
  - amounts hidden: `<ListLabel>Assigned</ListLabel><Money amount={line.assigned} currency={currency} />` in place of the form, left-aligned like the column's header, field and total row. To change an assigned amount, the user shows amounts again.
- `src/components/splits-editor.tsx:153`: "Left to assign: `<Money>`" is wrapped in `AmountsShown`, so it stays visible.
- `src/lib/transfers.ts`: `transferName` and `deleteTransferTitle` take a third argument `{ amountsHidden?: boolean }`. When it is true, `describeLegs` leaves out the amount:
  - both legs: "from Main current account to Credit card";
  - one leg: "sent from Main current account" / "received in Credit card";
  - `deleteTransferTitle` then says "Delete the transfer from Main current account to Credit card?" (no "of");
  - a transfer with a note is named by its note, as today.
  - Callers pass `useAmountsHidden()`: `components/transactions-table.tsx:183`, and `routes/_app/transactions.tsx:218`. In the route, read the hook at the top of `TransactionsPage` (line 72) and use the value in the delete callback, which stores the title in state. The eye button cannot be pressed while that dialog is open, so the stored title stays right.
- `src/components/ui/chart.tsx:220` stays **unchanged**. That line is the fallback used only when a `ChartTooltipContent` has no `formatter`. Our only tooltip passes one, and the guard test keeps it that way.
- No chart axis shows money today (the only axis is the trend's month labels). Bars, the pie and percentages stay visible.

**Not covered** (stays visible)

- Fields in dialogs and panels the user opens to add or edit something. The user is typing there, and a masked field could not be used.
- Text that is not an amount: percentages, progress bars (except Goals, below), the zero-balance count ("Show 3 zero-balance accounts"), and the filter chips "At least 100" / "At most 500" (the user's own filter, with no currency).
- The rule: the mask replaces what `Money` prints (and the amount in transfer names), nothing else.
- One exception: the Budget list's "over" word goes while amounts are hidden (`budget-view.tsx`, the Left cell). Its danger colour comes from `Money` and is masked already, so an overspent line looks like any other: the same "••••" in `text-subtle`, no extra word.
- Goals hide their progress too (owner's decision), so every goal looks the same whatever its progress (`goals-panel.tsx`): "•••• of ••••" without the percentage; the progress bar keeps its height but is empty on the `fill` track (it shows on the card in both modes), with no `aria-valuenow` and the `aria-valuetext` "progress hidden"; "In progress", "Reached" and "Past the target date" all read "Progress hidden" (owner's decision), so a goal does not tell whether it was reached by its date; "•••• a month needed" shows on every goal with a target date (the API leaves it out once a goal is reached). "No accounts linked" and the dates stay; a date reads the same whether it has passed or not. No goal card changes height when amounts are hidden or shown, at any width: the lines break by the card's own width, and a goal with a target date always keeps its "… a month needed" line (see DESIGN.md).
- The spending legend's amount (`charts.tsx`) has a minimum width of 8rem, so its "••••" moves no percentage, also where the legend sits beside the table (a card from 80rem). A category name too long for the legend is cut with "…", and its full name shows on hover (`title`).

**Guard test** (`test/amount-output.test.ts`). It reads `src/**/*.{ts,tsx}` as text, the same way `test/colour-rules.test.ts` does, and fails when:

- `formatMoney(` appears outside `src/lib/format.ts`, `src/components/money.tsx` and `src/lib/transfers.ts`;
- `.toLocaleString(` appears outside `src/components/ui/`;
- a `<ChartTooltipContent` is not directly followed by a `formatter=` prop (keep `formatter` as the first prop);
- `AmountsShown` appears outside `src/components/hide-amounts.tsx` and `src/components/splits-editor.tsx`.

### A5. Nav growth rule

Docs only. See "DESIGN.md text".

## Design

### Mock-ups

Rendered headless from the real tokens (`tokens.css`), Inter and lucide icons, with the sidebar's real spacing. They are static HTML, not the app. Folder: `/private/tmp/claude-501/-Users-rafalwolak-dev-cloudflare-money-tracker-online/31a399c6-32d0-4b66-927e-3df6151f187f/scratchpad/mock-footer-privacy/out/`

- `placement-{light,dark}.png`: today's sidebar, the type icon after the chevron (chosen), and the type icon first with the chevron after the name (rejected); the label button on hover and on focus.
- `masked-{light,dark}.png`: KPI cards, a table and a chart tooltip with figures, masked, and masked with letter spacing (rejected).
- `footer-{light,dark}.png`: the masked sidebar with the account menu open.
- `sheet-375-{shown,masked}-{light,dark}.png`: the phone sheet at 375px.
- `icons.png`: the type icon sets next to the nav and control icons.

**The mock-ups still show two older icon choices. The text in this plan wins:** the label button is drawn with `ChevronsDownUp` (final: `ChevronsUpDown`), and the saving group with `Vault` (final: `Coins`). The scratchpad folder can be cleared; nothing in the plan depends on the images.

### Design: shared rules (Part A and Part B)

- **24px edge.** The logo mark, row icons, group chevrons and avatars start 24px from the sidebar's left edge (8px frame + 8px group + 8px row padding). Nothing new breaks this.
- **Sizes.** Rows 36px (44px on touch). Icon buttons 32px (44px on touch). The section label row 32px (44px on touch). Icons are 16px lucide at the default stroke.
- **States.** Hover is `sidebar-accent` (`fill`) at 50% (Half Fill Hover Rule). The current page is `CURRENT_PILL`, unchanged. Focus is the 3px `focus` ring.
- **Tokens.** Only these: `text-default`, `text-subtle`, `text-danger` (through `destructive`), `danger-tint`, `sidebar-accent`, `sidebar-current`, `sidebar-current-edge`, `sidebar-ring`, `line`, `line-control`, `brand`. No new token.
- **Decorative icons** are `aria-hidden`. Every name starts with its visible text.

### 1. Footer layout (desktop and phone sheet)

```
 ⚙  Settings                                        36px row (44 on touch)
 (A) ana@example.com…                 ˄   [ 👁 ]     36px row: account menu (fills) + eye button (32px)
```

- Inside the existing "User" nav: the Settings `SidebarMenu` as today, then `div.mt-1.flex.items-center.gap-1` holding the account menu (`SidebarMenu className="min-w-0 flex-1"`) and the eye button.
- The eye button's right edge is 16px from the sidebar's edge, like the "+" (Add account) button above. The two icon buttons form one column.
- Phone sheet: the same two rows at 44px.

### 2. Hide amounts button

| Amounts | Icon     | Name and tooltip |
| ------- | -------- | ---------------- |
| shown   | `Eye`    | "Hide amounts"   |
| hidden  | `EyeOff` | "Show amounts"   |

- `Button variant="ghost" size="icon-sm"` with `ICON_BUTTON` (Half Fill hover, as on "…" and "+"). Move `ICON_BUTTON` from `sidebar-accounts.tsx` to `sidebar-parts.tsx` and export it. Icon 16px in `text-default`.
- No pressed fill and no colour while amounts are hidden. The `EyeOff` icon and the dots on every screen already show the state.
- Tooltip through `SidebarTip`, on its default side (above), with the same text as the name.

### 3. The masked look

- Markup as in A4, inside the `Money` span, whose classes end with `text-subtle`.
- **Size and weight are inherited** from the place the dots sit in, as the figure did. Only the colour changes.

  | Place                                                            | Size and weight                          | Alignment                         |
  | ---------------------------------------------------------------- | ---------------------------------------- | --------------------------------- |
  | Table amount cells (Transactions, Accounts, Budget, totals rows) | 14px; medium where the figure was medium | right, in the fixed number column |
  | List layout (container below 48rem)                              | same                                     | in the amount slot of line 1      |
  | KPI cards                                                        | KPI value size (`clamp`), semibold       | left, as the figure               |
  | Sidebar group totals / account balances                          | 13px medium / 13px regular               | right edge of the row             |
  | Chart tooltip                                                    | 12px                                     | right, in the value slot          |
  | Inline text ("Not in any line: ••••", "•••• of ••••")            | body size                                | inline                            |

- **Colour:** always `text-subtle`. It reaches 4.5:1 on every surface the dots can sit on: canvas, base, elevated (zebra rows), recessed (sidebar), fill (dark-mode pill) and the tooltip (`tokens.test.ts` already checks these pairs).
- **No letter spacing.** Inter's bullet already has wide side space, and extra spacing adds a gap after the last dot that pushes right-aligned dots off the column edge.
- **No minimum width.** Number columns keep their fixed widths, so table columns do not move. In the sidebar a shorter total only gives the name more room.
- **Switching** is instant, with no fade.

### 4. Footer account menu

**Trigger** (`SidebarMenuButton`, 36px, 44px on touch):

| Part    | Look                                                                                         |
| ------- | -------------------------------------------------------------------------------------------- |
| Avatar  | as today: shadcn `Avatar` 20px, letter in `text-xs font-medium`, on `bg-fill`; `aria-hidden` |
| Email   | 14px regular `text-default`; truncates; `title` holds it in full                             |
| Chevron | `ChevronUp` 16px `text-subtle`, `ml-auto`; does not rotate                                   |

- The email moves from `text-subtle` to `text-default`: it is a control now, and grey under Settings looked disabled.
- `ChevronUp`, not `ChevronDown`, because the menu opens above. `ChevronsUpDown` is already the expand-all icon.
- States: hover `fill` at 50%. Open: `fill` at 50%, also on hover (`data-[state=open]:bg-sidebar-accent/50 data-[state=open]:hover:bg-sidebar-accent/50`, as on the open Planning trigger). Focus: 3px ring. It never takes the current pill.

**Menu** (`DropdownMenuContent side="top" align="start" sideOffset={4}`, `className="w-(--radix-dropdown-menu-trigger-width) min-w-56"`):

1. `DropdownMenuLabel` with `font-normal text-subtle wrap-anywhere`: the full email.
2. `DropdownMenuSeparator`.
3. `DropdownMenuItem variant="destructive"` with `pointer-coarse:min-h-11` (as in `RowActions`): `LogOut` icon, then "Sign out". shadcn's destructive item already gives `text-danger` text and icon and a `danger-tint` highlight.

**Focus:**

- Enter, Space or ArrowDown on the trigger opens the menu and focuses the first item. A mouse click opens it with focus on the menu.
- Escape, a click outside, or choosing an item closes it and returns focus to the trigger (Radix). Tab closes it and moves on.
- "Sign out" goes to `/login`; focus starts there with the new page.
- Phone sheet: the first Escape closes only the menu (focus back on the trigger); a second Escape closes the sheet.

### 5. Expand/collapse all ("Accounts" label)

```text
<div className="flex h-8 items-center gap-1 pointer-coarse:h-11">
  <SidebarGroupLabel
    asChild
    className="w-auto gap-1.5 text-xs font-medium tracking-wider text-subtle uppercase hover:bg-sidebar-accent/50 hover:text-sidebar-foreground pointer-coarse:h-11 [&>svg]:size-3.5"
  >
    <button
      type="button"
      aria-label={`${ACCOUNTS_LABEL}${anyOpen ? TOGGLE_ALL_ENDING.collapse : TOGGLE_ALL_ENDING.expand}`}
      aria-expanded={anyOpen}
      aria-controls={listId}
      onClick={toggleAll}
    >
      <span>{ACCOUNTS_LABEL}</span>
      <ChevronsUpDown aria-hidden="true" />
    </button>
  </SidebarGroupLabel>
  <span className="flex-1" />
  {/* "…" options and "+" add, unchanged */}
</div>
```

- **Not a nav item:** the button hugs its text, so the hover fill covers only "ACCOUNTS ⇕" (about 100px), never the full row. It keeps the 12px uppercase label style in `text-subtle`, is 32px tall, and has no icon in the 24px column. The word "Accounts" stays exactly where it is today.
- **Icon:** `ChevronsUpDown`, 14px, always the same. The state is in the name, in `aria-expanded`, and in each group's own chevron.
- **Hover:** `fill` at 50%; text and icon go to `text-default`. **Focus:** the 3px ring that `SidebarGroupLabel` already draws.
- **No tooltip.** The name already says what a click does.
- **No groups:** plain text with `aria-hidden="true"`, as today.

### 6. Type icons on group rows

- **Row geometry:** chevron at 24px (16px wide), 8px gap, type icon at 48px (16px), 8px gap, name at 72px, total at the right edge. Same `gap-2` as today.
- **Size and colour:** 16px (the label's `[&>svg]:size-4`), `text-subtle` like the name.
- **The chevron stays first**, so all chevrons sit in one column.
- **Room:** at 320px, "Current accounts" with "≈ PLN 22,340.10" still fits. Long names truncate; totals never do.

### 7. Masked state, screen by screen

| Screen                | Becomes "••••"                                                                                                                                | Stays                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Sidebar               | group totals (no "≈"), account balances                                                                                                       | names, type icons, avatars, "Show N zero-balance accounts"                           |
| Dashboard             | the four KPI values; the cash-flow table; recent transaction amounts; spending list amounts                                                   | KPI labels, chart bars, the pie, spending percentages, dates                         |
| Accounts              | the balance column                                                                                                                            | names, types, status                                                                 |
| Transactions          | the amount column, without "+"/"−" or green; transfer names and the delete title lose the amount                                              | everything else, filter chips                                                        |
| Budget                | Carried in, Spent, Left, the totals row, "Not in any line", and "Assigned" (the field is replaced)                                            | line names, month switcher ("over" goes with the Left amount)                        |
| Goals                 | "•••• of ••••", "•••• a month needed", the percentage, the progress bar's fill and value, "In progress", "Reached" and "Past the target date" | "No accounts linked", dates                                                          |
| Recurring             | amounts                                                                                                                                       | names, dates, schedule                                                               |
| Analytics             | tooltip values, and the figures in the table and list beside each chart                                                                       | bars, the pie, percentages, month labels                                             |
| Dialogs, panels       | nothing                                                                                                                                       | every field; "Left to assign"; "Adjust balance" drops its "Current balance" sentence |
| Loading, empty, error | nothing to mask                                                                                                                               |                                                                                      |

## Changes

| File                                          | Change                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/account-groups.ts`                   | New `shownAccountIds(groups, closedGroups)` (A0).                                                                                                                                                                                                                                                                      |
| `src/components/app-sidebar.tsx`              | `AppSidebar` holds `closedGroups` and `hideZero`, calls `groupAccounts` once, passes `shownAccountIds` to `MainNav` (A0). `UserNav`: Settings row, then a row with `UserMenu` and `HideAmountsButton`; the sign-out code moves to `user-menu.tsx`.                                                                     |
| `src/components/sidebar-accounts.tsx`         | `AccountsSection` takes `groups`, `hiddenCount` and the lifted state as props (A0). Group row icon (A1). Accounts label becomes the expand/collapse-all button (A2). Account rows move into an `AccountRows` component, ready for Part B's popover. `GroupTotal` drops "≈" while masked (A4). `ICON_BUTTON` moves out. |
| `src/components/sidebar-parts.tsx`            | Exports `ICON_BUTTON` (moved from `sidebar-accounts.tsx`).                                                                                                                                                                                                                                                             |
| `src/lib/account-group-icons.ts`              | New. `ACCOUNT_GROUP_ICONS` (A1).                                                                                                                                                                                                                                                                                       |
| `src/components/user-menu.tsx`                | New. `UserMenu({ email })` (A3).                                                                                                                                                                                                                                                                                       |
| `src/components/hide-amounts.tsx`             | New. Provider, hooks, `AmountsShown`, `HideAmountsButton` (A4).                                                                                                                                                                                                                                                        |
| `src/components/money.tsx`                    | Masked branch. Doc comment: masking replaces the output; `formatMoney` is not called.                                                                                                                                                                                                                                  |
| `src/components/charts.tsx`                   | Trend tooltip uses `Money`; `formatMoney` import removed. Exports `trendTooltipFormatter(currency)`.                                                                                                                                                                                                                   |
| `src/components/account-panels.tsx`           | "Current balance" uses `Money` and is left out while amounts are hidden; `formatMoney` import removed.                                                                                                                                                                                                                 |
| `src/components/budget-view.tsx`              | "Assigned" cell: masked `Money` instead of the inline form while amounts are hidden.                                                                                                                                                                                                                                   |
| `src/components/splits-editor.tsx`            | "Left to assign" wrapped in `AmountsShown`.                                                                                                                                                                                                                                                                            |
| `src/lib/transfers.ts`                        | `transferName` and `deleteTransferTitle` accept `{ amountsHidden }` and leave the amount out when it is true.                                                                                                                                                                                                          |
| `src/components/transactions-table.tsx`       | Passes `useAmountsHidden()` to `transferName`.                                                                                                                                                                                                                                                                         |
| `src/routes/_app/transactions.tsx`            | Passes `useAmountsHidden()` to `deleteTransferTitle`.                                                                                                                                                                                                                                                                  |
| `src/lib/sidebar-state.ts`                    | `amountsHidden` and the `ha` key; default `false`; doc comments.                                                                                                                                                                                                                                                       |
| `src/routes/_app.tsx`                         | `HideAmountsProvider` around the shell; `AppError` reads the cookie.                                                                                                                                                                                                                                                   |
| `e2e/helpers.ts`                              | `signOut(page)`: opens the account menu and picks "Sign out". `watchHydration` moves here from `e2e/sidebar.spec.ts`.                                                                                                                                                                                                  |
| `e2e/auth.spec.ts`                            | Uses `signOut(page)`.                                                                                                                                                                                                                                                                                                  |
| `e2e/hide-amounts.spec.ts`                    | New.                                                                                                                                                                                                                                                                                                                   |
| `e2e/sidebar.spec.ts`, `e2e/a11y.spec.ts`     | Pill fix, expand all, user menu, masked amounts (see Tests).                                                                                                                                                                                                                                                           |
| `DESIGN.md`, `docs/cloudflare-port/PARITY.md` | Text and rows below.                                                                                                                                                                                                                                                                                                   |

## Steps

One commit per step, in this order. Each commit passes `pnpm -F @mt/web exec tsc --noEmit && pnpm -F @mt/web test`.

1. **"Sidebar: Transactions keeps the pill when the account row is hidden"**
   - Tests: `shownAccountIds` cases in `test/account-groups.test.ts`; the pill cases in `test/sidebar.test.tsx` (see Tests, A0).
   - Code: `shownAccountIds` in `lib/account-groups.ts`; lift `closedGroups` and `hideZero` into `AppSidebar`; new `AccountsSection` props; `MainNav` prop rename and doc comment.
   - `DESIGN.md`: the wording fix for the Transactions bullet (see "DESIGN.md text → Pill fix").
   - Add the collapse case to the e2e test "on a filtered Transactions page…" in `e2e/sidebar.spec.ts`.
2. **"Sidebar: an icon for each account type"**
   - `test/account-group-icons.test.ts`, then `src/lib/account-group-icons.ts`.
   - Group row icon in `sidebar-accounts.tsx`; extend `test/sidebar.test.tsx`.
3. **"Sidebar: the Accounts label expands or collapses every group"**
   - Tests in `test/sidebar.test.tsx`, then the button in `AccountsSection`.
4. **"Sidebar: user menu in the footer"**
   - Tests in `test/sidebar.test.tsx`: replace the "Sign out" checks at `:134` and `:151`; then `user-menu.tsx` and the `UserNav` change. Move `ICON_BUTTON` to `sidebar-parts.tsx` here.
   - `e2e/helpers.ts` `signOut`; update `e2e/auth.spec.ts:17`.
5. **"Sidebar cookie: remember Hide amounts"**
   - `ha` cases in `test/sidebar-state.test.ts`, then `sidebar-state.ts`. Add `amountsHidden: false` wherever existing tests spell out a full `SidebarState`.
6. **"Money: Hide amounts masks every amount"**
   - `test/hide-amounts.test.tsx` (Money, GroupTotal, provider, button), then `hide-amounts.tsx` and the `Money` and `GroupTotal` changes.
7. **"Hide amounts: eye button, chart tooltip, balance panel, Budget and transfer names"**
   - `test/amount-output.test.ts` (guard). It fails until `charts.tsx` and `account-panels.tsx` use `Money`.
   - Tests for the trend tooltip, balance panel, Budget "Assigned", "Left to assign" and the transfer names; then the changes in `charts.tsx`, `account-panels.tsx`, `budget-view.tsx`, `splits-editor.tsx`, `lib/transfers.ts` and its two callers.
   - Provider in `_app.tsx`, `AppError` cookie read, `HideAmountsButton` in the footer.
8. **"e2e: hide amounts, user menu, expand all"**
   - `e2e/hide-amounts.spec.ts`; Part A additions to `e2e/sidebar.spec.ts` and `e2e/a11y.spec.ts`. Move `watchHydration` to `e2e/helpers.ts`.
9. **"Docs: nav growth rule, user menu and Hide amounts"**
   - The rest of the `DESIGN.md` text and the PARITY rows below. Run `pnpm format && pnpm format:check && pnpm typecheck && pnpm test`, then `pnpm -F @mt/web e2e`.

Open the PR into `staging` after step 9.

## Tests

### Unit and component

**`test/account-groups.test.ts`** (extend)

- `shownAccountIds`: all groups open → every account id; one group closed → its ids are left out; groups from `groupAccounts({ hideZero: true })` → zero-balance ids are left out; no groups → `[]`.

**`test/sidebar.test.tsx`** (extend)

- **Pill fix (A0).** At `/transactions?accountId=a1`:
  - the account's group is closed (`closedGroups` holds its key): Transactions has `aria-current="page"` and `data-active="true"`; the Accounts nav has no `[data-active="true"]`; exactly one `[aria-current="page"]` in the document.
  - click the group open: the account row now has `aria-current="page"` and `data-active="true"`; Transactions has `aria-current="true"` and `data-active="false"`.
  - close the group again: the pill is back on Transactions.
  - the account has a zero balance and `hideZero` is on: Transactions carries the pill. After "Show 1 zero-balance account", the account row carries it.
  - the existing archived-account case keeps passing.
- **Type icons:** each group row has an `svg[aria-hidden="true"]` right after the chevron; the row's name is unchanged ("Cash" plus total).
- **Expand or collapse all.** Spy with `vi.spyOn(Document.prototype, 'cookie', 'set')` to count writes.
  - All open: the button is "Accounts, collapse all groups" with `aria-expanded="true"` and an `aria-controls` that points at an existing element. Its visible text is "Accounts".
  - Click: every group row has `aria-expanded="false"`, the cookie was written once, and the button is "Accounts, expand all groups" with `aria-expanded="false"`.
  - Click again: every group is open, one more write.
  - One group closed, others open: the name is "Accounts, collapse all groups".
  - "Hide zero balances" hides a whole group: "collapse all" closes only the shown groups.
  - No accounts: no such button, and the "Accounts" label is still there.
- **User menu**
  - The footer has a button named "ana@example.com, account menu" with `aria-haspopup="menu"`; there is no standalone "Sign out" button.
  - Opening it shows the email label and a "Sign out" `menuitem` with `data-variant="destructive"`. No "Account details" or "Help" items.
  - Choosing "Sign out" calls `authClient.signOut` (mock it) and navigates to `/login`.
  - Without an email: a button named "Account menu" with the visible text "Account", and the menu holds only "Sign out".
  - Settings is still a link row.
- **Hide amounts button in the footer:** present, named "Hide amounts".

**`test/sidebar-state.test.ts`** (extend)

- Default `amountsHidden: false`. `ha:1` → `true`; `ha:0` → `false`; `ha:2` → default.
- Round trip with `amountsHidden: true`.
- `updateSidebarCookie({ amountsHidden: true })` keeps the other keys and writes `ha%3A1`.

**`test/account-group-icons.test.ts`** (new)

- Every key in `ACCOUNT_CATEGORIES` plus `'other'` has an icon.
- No two keys share an icon.
- No icon equals one in `MAIN_NAV`, `PLANNING_LINKS` or `SETTINGS_ICON`.
- No icon equals one in `SIDEBAR_CONTROL_ICONS`, a list kept in the test (`ChevronRight`, `ChevronUp`, `ChevronsUpDown`, `Ellipsis`, `Plus`, `Eye`, `EyeOff`, `LogOut`, `UserRound`).

**`test/hide-amounts.test.tsx`** (new)

- **`Money` masked** (inside `HideAmountsProvider initialHidden`):
  - text content has no digit and no currency code; it is "••••amount hidden";
  - the bullets are `aria-hidden`; "amount hidden" is in an `.sr-only` span;
  - a negative level, `flow="in"` and `change` with a positive value all have `text-subtle` and neither `text-destructive` nor `text-success`;
  - a caller's `text-right min-w-24` stays on the element.
- **`Money` outside a provider** prints the figure as today.
- **`GroupTotal` masked:** no "≈", no "approximately", has "amount hidden".
- **`HideAmountsButton`:**
  - named "Hide amounts"; no `aria-pressed`;
  - click → named "Show amounts", the `Money` next to it is masked, and `document.cookie` holds `ha%3A1`;
  - click again → "Hide amounts", figures back, `ha%3A0`.
- **Trend tooltip:** render `ChartTooltipContent` with `active`, a payload for income and expense, and `trendTooltipFormatter('USD')`. Masked: no digits. Not masked: matches `/USD\s1,234\.50/` (`Money` puts a no-break space after the code).
- **Adjust balance panel:** shown → the text has "Current balance:" and the figure; hidden → no "Current balance", no "amount hidden", the paragraph starts "The difference is recorded", and the "New balance" field still holds the balance.
- **Budget "Assigned":** shown → a field named "Assigned for Food" and a button named "Set Food"; hidden → neither, and the cell has "amount hidden".
- **"Left to assign"** inside a hidden provider still shows its figure.

**`test/lib.test.ts`** (extend, next to the existing `transferName` and `deleteTransferTitle` cases)

- With `{ amountsHidden: true }`: both legs → "transfer from Main current account to Credit card" and "Delete the transfer from Main current account to Credit card?"; one leg → "Delete the transfer sent from Main current account?" and "transfer received in Credit card"; no digit in any of them. A transfer with a note keeps its note.
- Without the option, every existing case is unchanged.

**`test/amount-output.test.ts`** (new): the guard from A4.

### e2e

**`e2e/sidebar.spec.ts`** (add)

- **Pill fix:** in "on a filtered Transactions page…", after the Wallet row is current, close its group: Transactions has `aria-current="page"` and `data-active="true"`, and `[aria-current="page"]:visible` still counts 1. Open the group: the pill is back on the row.
- **Expand or collapse all:** click "Accounts, collapse all groups"; every group is closed; reload; still closed (server HTML); "Accounts, expand all groups" opens them.
- **User menu:** it opens with Enter, arrows reach "Sign out", Escape closes it and focus returns to the trigger.

**`e2e/hide-amounts.spec.ts`** (new, desktop 1280×900 unless noted)

1. **Mask, reload, unmask.**
   - Sign up, add a USD account with 1,000 and a 40 expense.
   - Click "Hide amounts". The button is now "Show amounts".
   - The sidebar and `main` text contain no match for `/[A-Z]{3}\s\d/`, and contain "••••". (`Money` prints the sign before the code and a no-break space after it, as in "−USD 40.00"; `\s` matches that space.)
   - The account's group button in the sidebar ("General", the type `addAccount` uses) has an accessible name that contains "amount hidden".
   - The `mt_sidebar` cookie contains `ha%3A1`.
   - Reload with `watchHydration`: still masked, no hydration messages.
2. **First paint.** A second context with `javaScriptEnabled: false` and the same `storageState` renders `/dashboard` with "••••" and no figures.
3. **Charts and pages.** On `/analytics`, hover a bar: the tooltip shows "••••", no figures. `/accounts`, `/transactions`, `/budget` (with one budget line) and `/goals` have no match for the regex. On `/budget` there is no "Assigned for …" field.
4. **Inputs stay usable.** Open "New transaction": the Amount field accepts "12.50" and shows it.
5. **Unmask.** "Show amounts" brings the figures back, and the cookie has `ha%3A0`.
6. **Phone** (375×812): the sheet footer has "Hide amounts", and it masks the page.

**`e2e/auth.spec.ts`:** sign out through `signOut(page)`.

**`e2e/a11y.spec.ts`** (light and dark, desktop and phone)

- After the existing pages: open the user menu → axe ("user menu"); Escape.
- Click "Hide amounts" → axe on `/dashboard` ("amounts hidden"), so the masked `text-subtle` contrast is checked; click "Show amounts".

## Data and money

- No schema, migration, API or `LedgerDO` change. Nothing here writes to the ledger.
- The only stored data is the browser cookie `mt_sidebar`. After this PR it holds `planning`, `hz`, group keys and `ha:<0|1>`. It is not `HttpOnly` (the browser writes it) and holds no personal data. One year, `SameSite=Lax`, as today.
- Amounts stay big.js TEXT decimals:
  - Masking replaces what `Money` prints. It does not touch `formatMoney`, `negate` or big.js, and never calls `Number()` on money.
  - Group totals keep coming from `lib/account-groups.ts` (big.js). `shownAccountIds` reads ids only.
  - The chart tooltip and the balance panel now print through `Money`, which removes two direct `formatMoney` calls. Budget's masked "Assigned" cell prints `line.assigned` through `Money`, as the other cells do.
  - The chart's `Number(...)` values (`charts.tsx:54`, `:109`) are for drawing only, as today.

## Risks

- **An amount escapes masking.** New code that formats money without `Money` would leak. Caught by the guard test and the e2e regex on the main pages and the sidebar. Not caught: amounts built into strings some other way. Review new `aria-label` and `title` text.
- **Lifting state breaks the accounts section.** Moving `closedGroups` and `hideZero` up could break the "Show N" focus move or the cookie writes. Caught by the existing tests "renders closed groups and hidden zero balances from the saved state" and "moves focus to the list options…", and by the e2e reload test.
- **Masked layout shift.** "••••" is narrower than most figures. Tables keep their fixed number-column widths; inline text such as "•••• of ••••" gets shorter. Accepted.
- **Hydration mismatch.** The `ha` state and the pill both come from the cookie, which server and browser both read. Caught by `watchHydration` in the hide-amounts and sidebar specs.
- **Sign out moves one click deeper.** Any test that clicks a "Sign out" button breaks; `e2e/auth.spec.ts` is the only one in the repo.
- **A budget is changed less easily while amounts are hidden.** The "Assigned" fields are hidden then; the user shows amounts to edit them. Accepted: the eye button is one click.
- **Conflict with `98331cd`** (the a11y spec split) if it lands in `staging` first. Rebase and put the new axe checks in their own tests.

## Acceptance

- [ ] On Transactions filtered to an account, exactly one sidebar item carries the pill: the account row while it is on screen, otherwise Transactions (group closed, account hidden as zero, archived, or accounts not loaded). Closing or opening the group moves the pill at once, and the server HTML has it in the right place.
- [ ] Each account group row shows its type icon after the chevron, hidden from screen readers. All icons differ from each other, from the nav icons and from the sidebar's control icons.
- [ ] The "Accounts" label is a button: "Accounts, collapse all groups" (`aria-expanded="true"`) while any shown group is open, otherwise "Accounts, expand all groups" (`aria-expanded="false"`). A click opens or closes every shown group with one cookie write, and the state survives a reload in server HTML. With no groups it is plain text.
- [ ] The footer has the Settings row, then the account menu trigger (avatar, email, ˄) named "{email}, account menu", and the Hide amounts button.
- [ ] The account menu holds the email and "Sign out" in the danger colour, and nothing that leads nowhere.
- [ ] "Hide amounts" masks every amount on every page as "••••" in `text-subtle`, with no sign and no red or green; screen readers hear "amount hidden". The button then reads "Show amounts".
- [ ] The masked state is in `mt_sidebar` as `ha:1`, and the server renders it (JavaScript off shows no figures). No hydration warnings.
- [ ] While amounts are hidden, every goal looks the same: "•••• of ••••" with no percentage, an empty progress bar with no `aria-valuenow` (`aria-valuetext` "progress hidden"), "Progress hidden" in place of "In progress", "Reached" and "Past the target date", and "•••• a month needed" on every goal with a target date. "No accounts linked" and the dates stay.
- [ ] At 375, 768 and 1280 wide, every goal card keeps its height when amounts are hidden or shown (`e2e/hide-amounts.spec.ts`).
- [ ] The analytics tooltip is masked. While hidden, the "Adjust balance" panel has no "Current balance" sentence, Budget "Assigned" cells show "••••" without a field, and transfer names and the transfer delete title have no amount. Fields in dialogs and panels stay usable, and "Left to assign" stays visible.
- [ ] Phones (below 768px): the sheet footer has the account menu and Hide amounts; the bottom bar is unchanged.
- [ ] axe (WCAG 2.2 AA, light and dark, desktop and phone) passes with the user menu open and with amounts hidden.
- [ ] `test/amount-output.test.ts` passes: no `formatMoney` or `toLocaleString` outside the allowed files, every chart tooltip has a formatter, `AmountsShown` is used only in the splits editor.
- [ ] No file in `apps/web/src/components/ui/` changed. No raw palette colour or `dark:` colour class added (`test/colour-rules.test.ts` passes).
- [ ] `DESIGN.md` and `PARITY.md` have the text below.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test` and `pnpm -F @mt/web e2e` pass.

## DESIGN.md text

Checked against `DESIGN.md` on `origin/staging` (`03ff40d`). Part A conflicts with four current lines: the pill fallback for Transactions (line 518), the chart rule "through `formatMoney`" (line 315), "Destructive: only inside a confirmation dialog" (line 420), and the footer's "Sign out" icon (lines 508 and 523). All four are replaced below. Everything else adds to existing sections.

### Pill fix (step 1)

**Components → Navigation → Sidebar**, the bullet "Transactions filtered to an account" (line 518). Replace it with:

> - Transactions filtered to an account: while the account's row is on screen, the row carries the pill and `aria-current="page"`, and Transactions gets `aria-current="true"`, a `brand` icon and no pill. When the row is not on screen (its group is closed, "Hide zero balances" hides it, it is archived, or the accounts did not load), Transactions keeps the pill and `aria-current="page"`. So exactly one item in the sidebar carries the pill.

### The rest (step 9)

**Colors → Chart → Drawing**, last bullet (line 315). Replace "…comes from the original decimal string through `formatMoney`." with:

> …comes from the original decimal string through `Money`, so Hide amounts masks it.

**Components → Buttons → Destructive** (line 420). Replace the bullet with:

> - **Destructive:** as a button, only inside a confirmation dialog, never directly in a row. In a menu, a destructive item (Delete in `RowActions`, Sign out in the account menu) is `text-danger`, comes last after a separator, and is highlighted with `danger-tint`. Sign out asks for no confirmation, because nothing is lost.

**Components → Row actions.** After the bullet that ends with "…names the Edit, More actions and Restore buttons.", add:

> - While amounts are hidden, a transfer named by its amount drops the amount: "Edit transfer from Main current account to Credit card", "Delete the transfer sent from Main current account?".

**Components → Money.** Add after "Bad input":

> - **Hide amounts:** the eye button in the sidebar footer replaces every `Money` with "••••".
>   - The whole output goes: no figure, sign, currency code, "≈", or success or danger colour. The dots are `text-subtle`, at the size and weight of the place they sit in. Screen readers hear "amount hidden".
>   - No letter spacing and no minimum width. Number columns keep their fixed widths, so nothing moves in a table.
>   - Text outside `Money` stays: percentages, progress bars and chart bars. Two exceptions:
>     - Budget's "over" word goes too, so an overspent line looks like any other (same "••••", same colour, no extra word).
>     - Goals hide their progress, so every goal looks the same: "•••• of ••••" with no percentage, an empty progress bar on the `fill` track with no value (no `aria-valuenow`; its `aria-valuetext` is "progress hidden"), "Progress hidden" in place of "In progress", "Reached" or "Past the target date", and "•••• a month needed" on every goal with a target date. "No accounts linked" and the dates stay; a date looks the same whether it has passed or not. No goal card changes height at any width: the card's lines break by the card's own width (a container query at 28rem), not by how long their text is. Below 28rem the saved amount, "of …" with the percentage, the status, the target date and "… a month needed" each get their own line; wider, the first two join, and so do the status and the date; from 42rem "… a month needed" joins them too. A goal with a target date always keeps the "… a month needed" line, even when it is empty (a reached goal while amounts show).
>   - The spending legend's amount has a minimum width of 8rem (up to "USD 9,999,999.99"), so "••••" moves no percentage.
>   - Fields in dialogs and panels stay usable. Three exceptions: Budget's "Assigned" field shows a saved amount at rest, so while hidden it becomes the masked `Money` (in the phone list that line keeps the field's 36px height, so the rows below stay put); "Adjust balance" leaves out its "Current balance" sentence; "Left to assign" in the splits editor stays visible (`AmountsShown`), because the user is working with it.
>   - The choice is saved in `mt_sidebar` (`ha`), so the server renders the masked state on first paint.
>
> **The Whole Mask Rule.** A hidden amount hides its figure, sign, currency and colour together. Masking happens only in `Money` (and in transfer names), so an amount printed any other way would leak. `test/amount-output.test.ts` keeps `formatMoney` and `toLocaleString` out of components and a `formatter` on every chart tooltip.

**Components → Navigation → Sidebar.**

- Line 508: replace "…; footer with Settings and the user row." with "…; footer with the Settings row, then the account menu and the Hide amounts button."
- Line 523: replace the bullet "Footer: Settings, then the user row (avatar, email, "Sign out" icon button). When the session did not load …" with:

> - **Footer:** the Settings row, then one row with the account menu (fills the width) and the Hide amounts button. The eye button lines up with the "+" (Add account) button above it.
> - **Account menu:** a sidebar row with the avatar, the email (`text-default`, truncates) and a `ChevronUp` in `text-subtle`. Its name is "{email}, account menu"; without a session it shows a `UserRound` icon and "Account" and is named "Account menu". The name is an `aria-label` built from the visible text, so it always starts with it (WCAG 2.5.3); a visually hidden span would be read as a block, with a space before the comma. The avatar's letter is drawn by CSS from `data-letter` (`before:content-[attr(data-letter)]`), not written as text, so the button has no visible text missing from its name. It opens a `DropdownMenu` above itself, as wide as the row (at least 14rem): the full email (wraps), a separator, then "Sign out" (destructive). The menu is not modal, as in `RowActions`. Hover and open: `fill` at 50%. It never takes the current pill. Settings stays a row, because it has sub-pages and a current state. Items are added only when their page exists.
> - **Hide amounts button:** a ghost `icon-sm` button with the Half Fill hover. The icon shows the state (`Eye` while amounts show, `EyeOff` while hidden); the name and tooltip say what a click does ("Hide amounts" / "Show amounts"). No `aria-pressed`. On phones it is in the sheet's footer only.

**Components → Navigation → ACCOUNTS section.**

- Line 527: replace "Section label: 12px, medium, uppercase, `tracking-wider`, `text-subtle`." with:

> - Section label: "Accounts", 12px, medium, uppercase, `tracking-wider`, `text-subtle`. With at least one group shown it is a button that collapses every shown group when any is open, and expands them all otherwise. It hugs its text and a 14px `ChevronsUpDown` (no full-width fill, so it does not look like a nav row); hover is `fill` at 50% with `text-default`; 32px tall (44px on touch); 3px focus ring. Its name starts with the visible word: "Accounts, collapse all groups" / "Accounts, expand all groups", with `aria-expanded`. One cookie write per click. No tooltip. With no groups it is plain text.

- Line 530: replace the "Group row: …" bullet with:

> - Group row: a leading chevron (rotates 90°, 100ms, instant with reduced motion) at the 24px edge; the type icon (16px, `text-subtle`, `aria-hidden`) 8px after it; the plural type name in 13px medium `text-subtle` (truncates); the total in 13px medium tabular `text-default` (never truncates).
> - Type icons: `ACCOUNT_GROUP_ICONS` (`lib/account-group-icons.ts`), one lucide icon per type plus "Other". Never a nav icon or an icon a sidebar control uses.

- **Group totals** (after line 538), add: "While amounts are hidden: '••••' in `text-subtle`, without '≈'."

**Components → Navigation**, new bullet after the Sidebar bullets:

> - **Nav growth rule:** a nav item gets sub-items only when it has 2 or more real pages. Never a dead link or a "coming soon" item. The section has no page of its own; the bottom bar goes to its first child; it uses the same `children` pattern as Planning. Each section opens on its own (not an accordion) and remembers its state in `mt_sidebar`.

**Do's and Don'ts.**

- Add to **Do**: "**Do** give every `ChartTooltipContent` a `formatter` that prints amounts through `Money`."
- Add to **Don't**: "**Don't** call `formatMoney` outside `Money`; Hide amounts cannot mask it."

## PARITY.md rows

In section 11, below the row "Sidebar: 5 items…" (line 227). In English, statuses from the legend. Run `pnpm format` afterwards to realign the table.

```
| Hiding amounts (eye button in the sidebar footer) | Done | - | `components/hide-amounts.tsx`, `components/money.tsx`; state in the `mt_sidebar` cookie (`ha`), so the server renders hidden amounts right away (upstream: localStorage); amounts without sign and color, a screen reader hears "amount hidden"; fields in edit dialogs are not hidden, and the "Assigned" field in the budget is replaced by a hidden amount |
| Sidebar: user menu (sign-out), collapse and expand all account groups, account type icons | Done | - | `components/user-menu.tsx`, `components/sidebar-accounts.tsx`, `lib/account-group-icons.ts`; account details and help later |
```

## Upstream and licence

Upstream is a behaviour spec only: `legacy/moneymatter/packages/frontend/src/components/sidebar/hide-amounts-button.vue` and `legacy/moneymatter/packages/frontend/src/js/helpers/formatters.ts` (`maskAmountText`). Upstream stores hidden amounts in localStorage and keeps colour on masked amounts. Our code is new and differs on both points. No per-file AGPL header; `NOTICE.md` already covers ported behaviour.
