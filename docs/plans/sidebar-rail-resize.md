# Sidebar: drag to resize and the icon rail (Part B)

| Part | Branch                     | Cut from                                     | PR into   | Plan file                           |
| ---- | -------------------------- | -------------------------------------------- | --------- | ----------------------------------- |
| B    | `feat/sidebar-rail-resize` | `origin/staging`, after the Part A PR merges | `staging` | `docs/plans/sidebar-rail-resize.md` |

Part A shipped in `feat/sidebar-footer-privacy`; see `docs/plans/sidebar-footer-privacy.md`. This plan needs Part A merged: it uses the user menu (`components/user-menu.tsx`), the type icons (`lib/account-group-icons.ts`), `AccountRows`, `ICON_BUTTON` in `sidebar-parts.tsx`, `HideAmountsButton`, and the lifted account state in `AppSidebar`.

The owner settled the minimum width (256px) and the rail width (64px); see "Decisions".

## Goal

Desktop only (768px and wider). Phones keep today's sheet and bottom bar; nothing changes there.

- **Drag to resize.** The user drags the sidebar's right edge to make it narrower or wider, from 256px to 420px. The width is saved per browser and is right on first paint. Keyboard users get the same control: the edge is a focusable `separator`, and the user menu has a "Sidebar width" choice of Narrow, Default and Wide (WCAG 2.5.7).
- **Icon rail.** Ctrl/Cmd+B or the header's sidebar button shrinks the sidebar to a 64px column of icons. Each account group shows as its type icon, and a click opens a popover with that group's accounts and balances. Expanding brings back the saved width.

## Constraints

- **Money:** amounts are TEXT decimal strings handled with big.js, never JS floats. The rail popover prints totals through `GroupTotal` and balances through `Money`, so Hide amounts applies there too. Never call `Number()` on money. Sidebar widths are UI pixels, not money, so plain integers are fine for them.
- **Ledger:** nothing in this PR writes money. No schema, migration, API or `LedgerDO` change.
- **Colour:** semantic tokens only (the list is in "Design: shared rules"). No Tailwind palette classes, no `dark:` colour classes, no hex values or colour functions in TSX. `dark:` stays fine for non-colour things, such as swapping the logo mark image (`dark:hidden`). `apps/web/test/colour-rules.test.ts` enforces this.
- **shadcn only.** No file in `apps/web/src/components/ui/` changes. Every shadcn adjustment is a class at the place we use the component.
- **Comments** describe the current code, not its history.
- **Checks:** every commit passes `pnpm -F @mt/web exec tsc --noEmit && pnpm -F @mt/web test`. Before the PR: `pnpm format:check && pnpm typecheck && pnpm test`, then `pnpm -F @mt/web e2e`.
- Work on `feat/sidebar-rail-resize`, open a PR into `staging`, do not push to `main`.

## Before you start

- All paths are under `apps/web/` unless noted.
- Rebase on `staging` once Part A is merged. Then read `src/components/app-sidebar.tsx`, `src/components/sidebar-accounts.tsx`, `src/components/sidebar-parts.tsx`, `src/components/user-menu.tsx` and `src/routes/_app.tsx`.
- `CURRENT_PILL` and `SidebarTip` (`sidebar-parts.tsx`) stay as they are. Rail buttons reuse `CURRENT_PILL`; do not restyle current items.
- Unit tests in `apps/web` run in vitest with **jsdom**. `test/setup.ts` already stubs `matchMedia`, `ResizeObserver` and pointer capture. The `sidebar()` helper in `test/sidebar.test.tsx` renders a bare `<SidebarProvider>`; give it a `defaultOpen` option for the rail tests.
- Write the tests in each commit before the code.
- Where "Design" disagrees with an earlier section on looks, the design section wins. Behaviour and accessibility stay as the earlier sections say.

### Facts found on `origin/staging` (they shape the plan)

1. `SidebarState.open` already exists. It comes from shadcn's `sidebar_state` cookie (`lib/sidebar-state.ts`), which lasts only 7 days (`ui/sidebar.tsx:19`). `mt_sidebar` lasts a year.
2. `_app.tsx` sets the width with a fixed `SIDEBAR_STYLE = { '--sidebar-width': '20rem' }` (line 25) and an uncontrolled `SidebarProvider defaultOpen={sidebarState.open}`.
3. shadcn's inset sidebar: the gap is `--sidebar-width-icon` + 16px when collapsed, the container is that + 2px (`ui/sidebar.tsx:227`, `:240`). The page panel gets `ml-2` when collapsed (`:312`). Rail menu buttons are forced to `size-8! p-2!` (`:469`).
4. `useIsMobile` starts as `false` on the server and on the first client render (`hooks/use-mobile.ts`), then updates in an effect.
5. `public/brand/` has only the two lockups, `email-mark.png` and the favicon. There is no mark-only SVG yet.
6. After Part A, `AppSidebar` holds `closedGroups` and `hideZero` and passes `shownAccountIds` to `MainNav`, so exactly one item carries the pill. The rail needs its own rule for this (see B6, "The pill in the rail").

## Decisions

### Settled by the owner

1. **Two PRs.** Part A (footer, privacy, type icons) first; this PR second.
2. **Expand/collapse-all name** (Part A): "Accounts, collapse all groups" / "Accounts, expand all groups".
3. **Accounts in the rail.** One icon button per account group, each with its own popover of balances.
4. **Adjust balance panel** (Part A): while amounts are hidden, the "Current balance" sentence is left out.
5. **Minimum sidebar width: 256px.** With the type icons from Part A, a group row at width W has about W − 96px for the name and the total. At 256px a group like "Current accounts ≈ PLN 22,340.10" keeps about 50px for its name ("Curre…"). 256px is also the Narrow preset.
6. **Rail width: 64px.** At 64px (`--sidebar-width-icon: 3rem`) the icons stay within 1px of where they are when the sidebar is expanded (24px from the edge, which centres a 16px icon at 32px, the middle of the 64px rail), so a toggle only clips the labels.

Earlier decisions, still in force:

- Keep grouping by account type, full-figure totals (never compact), our phone bottom bar, and nav sections that open on their own (not an accordion).
- The current page is the raised pill from PR #76.
- The footer user menu holds "Sign out" in the danger colour and, in this PR, the "Sidebar width" radio group. There is no third footer button.
- Settings stays a sidebar row.

### Designer decisions (the owner may overrule)

- Narrow / Default / Wide presets are 256 / 320 / 400 px.
- The handle is invisible at rest; a line shows on hover, while dragging and on focus (see "Design").
- The rail Planning item opens a menu, not a link to Budget, because a link would hide Goals and Recurring. It matches upstream's flyout.
- The rail group popover is a click popover, not upstream's hover card. Hover cards cannot be reached by keyboard or touch (WCAG 2.1.1, 1.4.13).

## What to build

### B1. Width limits

- Min 256px, max 420px, default 320px (today's 20rem), step 16px. Stored as whole pixels.
- **Viewport limit.** The sidebar never leaves the page panel narrower than 440px.
  - JS: `viewportMaxWidth(innerWidth) = max(256, min(420, innerWidth - 448))`. The 448 is the 440px panel plus its 8px right frame.
  - Examples: 600 → 256, 768 → 320, 868 → 420, 1280 → 420.
- **What `--sidebar-width` gets:**
  - while dragging: `${px}px`, already clamped in JS;
  - once committed: `min(${px}px, max(256px, 100vw - 448px))`. The CSS `min()` applies the viewport limit in server HTML, which has no `innerWidth`. Without it, a narrow window would render the saved 420px, then jump after hydration.
  - When a drag ends, the hook writes this same string to the DOM, so React and the DOM hold the same value.

### B2. Saving the width and the open state

- Width goes into `mt_sidebar` as `w:<int>`. The server reads it through `lib/read-sidebar-state.ts` (no change there), so the first paint is right.
- Parsing `w`:
  - only 1 to 4 digits (`/^\d{1,4}$/`);
  - clamped to [256, 420];
  - anything else falls back to 320;
  - the last of repeated keys wins, as today.
- The cookie is written on commit only: pointerup, a key press, a menu pick or a reset. Never on a move. No sync between tabs.
- **Open state.** shadcn's `sidebar_state` cookie lasts 7 days, so after a week the rail would reset to expanded while the width stayed. Fix, without touching `ui/sidebar.tsx`:
  - also store `open:<0|1>` in `mt_sidebar`;
  - `_app.tsx` drives `SidebarProvider` with `open` and `onOpenChange`, and writes `open` there;
  - reading order: `open` from `mt_sidebar`, then `sidebar_state`, then the default (open);
  - shadcn keeps writing its own cookie and keeps Ctrl/Cmd+B.
- `updateSidebarCookie` now accepts `open` and `width` (its type becomes `Partial<SidebarState>`).

### B3. While dragging

- `data-resizing` is set on the `[data-slot=sidebar-wrapper]` node directly, not through React.
- The `SidebarProvider` `className` turns off shadcn's width transitions while it is set:
  ```
  data-[resizing]:**:data-[slot=sidebar-gap]:transition-none
  data-[resizing]:**:data-[slot=sidebar-container]:transition-none
  ```
  Each selector outranks shadcn's single-class `transition-[width]`. The same `className` adds `motion-reduce:` versions, so the rail toggle is instant with reduced motion.
- Body: `cursor: col-resize` and `user-select: none`. Save the old inline values and restore them at the end.
- Pointer capture on the handle. Listeners live on `window` behind one `AbortController`, so one `abort()` removes them all.
- At most one style write per animation frame, using the latest `clientX`.
- Edge cases:
  - **Accepted pointers:** only the primary button (`button === 0`) of a primary pointer (`isPrimary`).
  - **A second pointerdown during a drag:** ignored.
  - **pointerup or lostpointercapture:** commit. Stopping twice is harmless.
  - **pointercancel or Escape:** go back to the start width; no commit.
  - **Unmount mid-drag** (Ctrl+B, or the window shrinks below 768px): revert, restore the body styles, remove `data-resizing`, drop the listeners, cancel the pending frame.
  - **Width unchanged:** no state change and no cookie write. A plain click or double-click writes nothing extra.
- The drag starts from the width actually shown, `min(width, viewportMax)`, so the edge stays under the pointer.

### B4. Resize handle

- An 8px hit area on the container's right edge (`absolute inset-y-0 right-0 w-2`). The container is `fixed`, so it is the positioned parent. With the `inset` variant this is exactly the 8px gap between the sidebar and the page panel.
- Invisible at rest; a line on hover, while dragging and on focus (values in "Design"). `touch-none`, `cursor-col-resize`.
- Double-click resets to 320.
- Not rendered when collapsed or when `isMobile` is true. In phone server HTML it sits inside shadcn's `hidden md:flex` container, so it never shows there.
- **Accessibility attributes:**
  - `role="separator"`, `aria-orientation="vertical"`, `tabIndex={0}`;
  - `aria-controls="app-sidebar"` (`<Sidebar id="app-sidebar">`; on desktop shadcn puts the id on the container);
  - `aria-label="Sidebar width"`;
  - `aria-valuemin={256}`, `aria-valuemax={viewportMax}`, `aria-valuenow={shown width}`, `aria-valuetext="{px} pixels"`;
  - while dragging, the hook updates `aria-valuenow` and `aria-valuetext` on the DOM node too;
  - `viewportMax` is 420 on the server and on the first client render, so hydration matches. An effect sets the real value after mount and on `resize`.
- **Keyboard** (APG Window Splitter pattern):

  | Key        | Action                                |
  | ---------- | ------------------------------------- |
  | Left/Right | 16px narrower/wider, clamped; commits |
  | Home       | 256px                                 |
  | End        | `viewportMax`                         |
  | Enter      | collapses to the icon rail            |

- **Enter** collapses, because APG defines Enter on a splitter as "collapse, or restore if collapsed". The handle is gone in the rail, so focus first moves to the header's sidebar button (`[data-slot=sidebar-trigger]`), then the sidebar collapses. That button now reports `aria-expanded="false"`; Enter or Space on it restores the width. To reset by keyboard, use "Default" in the user menu.
- Focus: see "Design → Handle".

### B5. "Sidebar width" in the user menu (WCAG 2.5.7)

- In `UserMenu`, between the email label and the separator before "Sign out":
  - `DropdownMenuLabel` "Sidebar width";
  - `DropdownMenuRadioGroup` with Narrow (256px), Default (320px), Wide (400px). The checked item is the preset equal to the current width; after a custom drag, none is checked.
- Picking a width in the rail also expands the sidebar, so the user sees the result.
- Hidden on phones (`isMobile`). The menu mounts only when opened, so this causes no hydration mismatch.
- The same control covers WCAG 2.5.8 (Target Size): the 8px handle relies on the "equivalent control" exception, and this menu is that control.

### B6. Icon rail

- `<Sidebar variant="inset" collapsible="icon" id="app-sidebar">`, with `--sidebar-width-icon: 3rem` on the provider. With shadcn's inset math the gap is 64px, the container 66px, and the inner column 50px.
- shadcn adds `ml-2` to the page panel whenever the sidebar is collapsed, which makes a 14px gap in the rail. Override it on `SidebarInset`: `md:peer-data-[variant=inset]:peer-data-[state=collapsed]:peer-data-[collapsible=icon]:ml-0.5`. This gives the same 8px gap as when expanded and outranks shadcn's class.
- **Hide with CSS, not conditional rendering.**
  - Expanded-only parts: `group-data-[collapsible=icon]:hidden`.
  - Rail-only parts: `hidden group-data-[collapsible=icon]:flex`.
  - `display: none` removes them from the Tab order and the accessibility tree.
  - Parts stay mounted, so Planning's open state, the account groups and the user's choices survive a toggle. Server and client render the same HTML.
  - The phone sheet has no `.group[data-collapsible]` parent, so it always shows the full tree.
  - **Built differently:** the rail-only parts (logo mark, Planning menu, `AccountsRail`) render only when the sidebar is collapsed on desktop (`useInRail()`), and their expanded counterparts (lockup, Planning section, `AccountsSection`) swap with them, instead of both being mounted and hidden with CSS. Mounted side by side, every one of them was a duplicate control: two "Planning" buttons and two sets of account controls in the DOM for screen readers and for tests that query by role. Nothing is lost on a toggle: `closedGroups` and `hideZero` live in `AppSidebar`, and Planning's open state in `PlanningItem`, which stays mounted and only returns `PlanningRailItem` in the rail.
- **What each part shows in the rail:**

  | Part          | In the rail                                                                                                                                                                                                                                                              |
  | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Logo          | The mark only, same link and name. The lockup is hidden.                                                                                                                                                                                                                 |
  | Main          | Same elements. shadcn shrinks the button and clips the label; the label stays the accessible name. Add `tooltip={label}` (shadcn shows it only when collapsed and not on phones).                                                                                        |
  | Planning      | A rail-only `DropdownMenu` (`side="right" align="start"`) with the label "Planning" and Budget, Goals, Recurring as links with their icons. Its trigger takes the pill on a Planning page, and has a "Planning" tooltip.                                                 |
  | Accounts      | One rail-only button per shown group, with that group's type icon and `tooltip={group.label}`. A click opens a `Popover` (`side="right" align="start"`) with the group's name, total and account rows with balances, and a "Manage accounts" link. Closes on navigation. |
  | Footer        | Stacked: Settings (tooltip), Hide amounts (tooltip on the right), the user menu trigger (avatar only, tooltip with the email).                                                                                                                                           |
  | Resize handle | Not rendered.                                                                                                                                                                                                                                                            |

- **Accounts rail (`AccountsRail`)**
  - It lives inside `AccountsSection`, which already gets `groups` from `AppSidebar` (Part A).
  - The popover is labelled by its title row (`aria-labelledby`). Its account rows reuse `AccountRows` from Part A, so balances go through `Money` and follow Hide amounts.
  - Groups fully hidden by "Hide zero balances" get no button. With no active accounts, the rail shows no account buttons.
  - This step can be dropped on its own; then the accounts are simply hidden in the rail.
- **The pill in the rail.** Part A's rule is "exactly one item carries the pill". In the rail, account rows are never on screen, so:
  - a group's rail button carries the pill (`isActive`, `CURRENT_PILL`) and `aria-current="true"` when the filtered account belongs to it, the same way the Planning trigger does on a Planning page;
  - Transactions then gets `aria-current="true"`, a `brand` icon and no pill;
  - in `AppSidebar`: `const inRail = state === 'collapsed' && !isMobile` (from `useSidebar()`), and `MainNav` gets `shownAccountIds(groups, inRail ? [] : closedGroups)`. A closed group still has its rail button, so it counts as shown in the rail;
  - if the account has no rail button (hidden as zero, archived, accounts not loaded), Transactions keeps the pill, as in Part A;
  - inside the popover, the current account's row has `aria-current="page"` and the pill.
  - Server and first client render agree: `state` comes from the cookie and `isMobile` starts `false` on both. On a phone, `isMobile` turns `true` after mount and the expanded rule applies; the sheet is closed at that point, so nothing jumps on screen.
- **Rail buttons**
  - shadcn forces 32px (`size-8! p-2!`) in icon mode. Our rows are 36px (44px on touch). Override at the use site: `group-data-[collapsible=icon]:size-9! group-data-[collapsible=icon]:p-2.5!` plus a `pointer-coarse:` 44px version. The user menu trigger uses `p-2!` so its 20px avatar fits.
  - Rail `SidebarGroup`s drop their side padding (`group-data-[collapsible=icon]:px-0`), so 36px buttons (44px on touch) fit the 50px column.
  - Centre them with `group-data-[collapsible=icon]:items-center` on our `SidebarMenu`s.
- **Collapse and expand controls**
  - Ctrl/Cmd+B (shadcn).
  - The header `SidebarTrigger`, wrapped in a small `ShellSidebarTrigger` in `_app.tsx` that uses `useSidebar()`:
    - `aria-expanded`: `openMobile` on phones, `open` on desktop;
    - `aria-controls="app-sidebar"` on desktop only (the closed phone sheet has no such element);
    - a tooltip "Collapse sidebar (⌘B)" or "Expand sidebar (⌘B)" (Ctrl+B off Mac, detected after mount);
    - its name stays "Toggle Sidebar", so existing e2e locators keep working.
  - Collapsing never changes the saved width, so expanding brings it back.
- **Focus rescue:** when the sidebar collapses while focus is on something the rail hides (say an account row, then Ctrl+B), move focus to the header trigger. An effect in `AppSidebar` checks `el.getClientRects().length === 0`.

### B7. Upstream and licence

- Upstream is a behaviour spec only. In `legacy/moneymatter/packages/frontend/src/`: `composable/use-resizable-width.ts` and its test, `components/common/resize-handle.vue`, `components/sidebar/index.vue`, `components/sidebar/sidebar-rail.vue`, `components/sidebar/use-sidebar-collapsed.ts`.
- Upstream stores the width in localStorage, and its handle has no keyboard support and no cancel. Our code is new and differs on each point. No per-file AGPL header; `NOTICE.md` already covers ported behaviour.

## Design

### Design: shared rules (Part A and Part B)

- **24px edge.** The logo mark, row icons, group chevrons and avatars start 24px from the sidebar's left edge (8px frame + 8px group + 8px row padding). Nothing new breaks this.
- **Sizes.** Rows 36px (44px on touch). Icon buttons 32px (44px on touch). The section label row 32px (44px on touch). Icons are 16px lucide at the default stroke.
- **States.** Hover is `sidebar-accent` (`fill`) at 50% (Half Fill Hover Rule). The current page is `CURRENT_PILL`, unchanged. Focus is the 3px `focus` ring.
- **Tokens.** Only these: `text-default`, `text-subtle`, `text-danger` (through `destructive`), `danger-tint`, `sidebar-accent`, `sidebar-current`, `sidebar-current-edge`, `sidebar-ring`, `line`, `line-control`, `brand`. No new token.
- **Decorative icons** are `aria-hidden`. Every name starts with its visible text.

### Design: Part B

Confirm these against the built app at step 7.

- **Handle.**
  - A 2px line in the middle of the 8px gap: 3px from the sidebar and 3px from the panel's 1px ring, so it never touches the ring.
  - At rest: invisible. Hover: `bg-line-control`, after 150ms (`delay-150`), so it does not flash when the pointer passes. Dragging: `bg-brand`, since the user is acting (Orange Means Act Rule).
  - Keyboard focus: the line becomes 3px wide in the `focus` colour (`ring-sidebar-ring` token), full height. That is the same colour and width as every other focus ring, on a target that cannot hold an outline.
- **Rail buttons:** 36px square (44px on touch), `p-2.5!`, centred. Current state: `CURRENT_PILL`. Hover: Half Fill. Tooltips on the right.
- **Logo mark:** crop the mark from the two lockups into `public/brand/mark-light.svg` and `mark-dark.svg`, shown at 24px and centred in the column, with the same link and name. Switch them with `dark:hidden` / `hidden dark:block`, as `components/logo.tsx` does. Not the favicon tile: its filled square would look like a button.
- **Planning rail menu:**
  - `DropdownMenuLabel` "Planning".
  - Budget, Goals and Recurring as links with their 16px icons.
  - The current child: `aria-current="page"`, medium weight and a `brand` icon, the same cue as the nav. No fill, because in a menu fill means keyboard highlight.
  - On a Planning page the trigger takes the pill.
- **Group popover:**
  - `PopoverContent side="right" align="start"`, `w-72` (288px, the phone sheet's width), `bg-sidebar p-2`, with the popover's ring and `shadow-md`. On `bg-sidebar` the account rows, hover and pill use the same tokens as in the sidebar.
  - Title row: type icon, group name (13px medium `text-subtle`), `GroupTotal` on the right. This is the expanded group header without its chevron.
  - Then `AccountRows`, a separator, and a "Manage accounts" link row (ghost, `text-subtle`, like "Show N zero-balance accounts").
  - Height: at most the space available (`max-h-(--radix-popover-content-available-height)`), scrolling inside. The Hide amounts rules apply.
- **Account menu in the rail:** the trigger shows only the avatar (`p-2!`), with the email as tooltip. The email gets `group-data-[collapsible=icon]:sr-only` (not `hidden`), so the name stays "{email}, account menu". The chevron is hidden. The menu opens `side="right" align="end"`.
- **Sidebar width items:** `DropdownMenuLabel` "Sidebar width", then `DropdownMenuRadioItem`s "Narrow", "Default", "Wide". Each shows its width on the right in `ml-auto text-xs text-subtle tabular-nums` ("256 px").
- **Rail footer:** stacked top to bottom: Settings, Hide amounts, account menu. The account menu stays at the bottom-left, as when expanded.
- **Motion:** shadcn's 200ms linear width change for the rail toggle; instant with reduced motion; none while dragging.

## Changes

| File                                           | Change                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/sidebar-width.ts`                     | New, pure. `SIDEBAR_WIDTH = { min: 256, max: 420, default: 320, step: 16 }`, `SIDEBAR_WIDTH_PRESETS` (Narrow 256, Default 320, Wide 400), `VIEWPORT_RESERVE = 448`, `clampWidth(px, max?)` (rounds, clamps; max wins when below min), `viewportMaxWidth(innerWidth)`, `sidebarWidthCss(px)`, `presetFor(px)` (the preset value as a string, or `''`).                                                                              |
| `src/lib/sidebar-state.ts`                     | `width: number` (default 320); `w` and `open` keys as in B2; `updateSidebarCookie` accepts `open` and `width`; doc comments say which cookie wins.                                                                                                                                                                                                                                                                                 |
| `src/hooks/use-sidebar-resize.ts`              | New. Signature below.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/components/sidebar-resize-handle.tsx`     | New. Props `width`, `onWidthChange`. Uses `useSidebar()`; returns `null` when collapsed or on a phone. Separator, ARIA, keys, `onDoubleClick={reset}`, `data-resizing` for its own active style.                                                                                                                                                                                                                                   |
| `src/components/user-menu.tsx`                 | Props gain `width`, `onWidthChange`; the "Sidebar width" group (B5); rail classes on the trigger; `side="right" align="end"` in the rail.                                                                                                                                                                                                                                                                                          |
| `src/components/sidebar-accounts.tsx`          | The expanded section gets `group-data-[collapsible=icon]:hidden`; new rail-only `AccountsRail` (B6).                                                                                                                                                                                                                                                                                                                               |
| `src/components/app-sidebar.tsx`               | Props `width`, `onWidthChange`. `collapsible="icon"`, `id="app-sidebar"`. Logo mark in the rail. Main links get `tooltip`. `PlanningItem` hidden in the rail; new `PlanningRailItem`. Rail size and centring classes. Footer stacks in the rail. `<SidebarResizeHandle>` as the last child of `<Sidebar>`. The rail pill rule (`inRail`). Focus rescue effect.                                                                     |
| `src/routes/_app.tsx`                          | `Shell` holds `width` and `open`. `onWidthChange(px)`: set state, then `updateSidebarCookie({ width: px })`. Controlled `SidebarProvider` (`open`, `onOpenChange` writing `open`); `style` from `sidebarWidthCss(width)` plus `--sidebar-width-icon: 3rem`, replacing `SIDEBAR_STYLE` (keep its note that the phone sheet keeps 18rem); transition classes. `SidebarInset` gets the rail `ml-0.5` override. `ShellSidebarTrigger`. |
| `public/brand/mark-light.svg`, `mark-dark.svg` | New: the mark cropped from the lockups.                                                                                                                                                                                                                                                                                                                                                                                            |
| `e2e/sidebar-resize.spec.ts`                   | New.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `e2e/sidebar.spec.ts`, `e2e/a11y.spec.ts`      | Rail updates (see Tests).                                                                                                                                                                                                                                                                                                                                                                                                          |
| Docs                                           | `DESIGN.md`, `PARITY.md`, and a "superseded" note in `docs/plans/sidebar-accounts-tree.md` under "No icon rail" (line 472).                                                                                                                                                                                                                                                                                                        |

`src/lib/read-sidebar-state.ts` does not change.

Hook signature:

```ts
export function useSidebarResize(options: {
  width: number; // committed px
  onCommit: (px: number) => void;
}): {
  handleRef: React.RefObject<HTMLDivElement | null>;
  maxWidth: number; // viewport-aware; 420 until mounted
  shownWidth: number; // min(width, maxWidth)
  resizing: boolean; // set once at start and once at end, never per move
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  reset: () => void; // commits SIDEBAR_WIDTH.default
  step: (to: number) => void; // clamps, writes the DOM, commits
};
```

It finds the wrapper with `handleRef.current.closest('[data-slot="sidebar-wrapper"]')`. The Escape listener is on `window`, during a drag only.

## Steps

One commit per step. Each commit passes `pnpm -F @mt/web exec tsc --noEmit && pnpm -F @mt/web test`.

1. **"Sidebar width: limits and helpers"**: `test/sidebar-width.test.ts`, then `src/lib/sidebar-width.ts`.
2. **"Sidebar cookie: width and open state"**: extend `test/sidebar-state.test.ts`, then `sidebar-state.ts`.
3. **"Shell: controlled sidebar with a saved width"**: in `_app.tsx`, the `width` and `open` state, the computed style, the controlled provider, the transition and reduced-motion classes, `ShellSidebarTrigger`. Still `collapsible="offcanvas"`, no handle yet. Check by hand that the width and the collapsed state survive a reload.
4. **"Sidebar: resize hook"**: `test/use-sidebar-resize.test.tsx`, then the hook.
5. **"Sidebar: resize handle"**: `test/sidebar-resize-handle.test.tsx`, then the component, mounted in `AppSidebar`. Check by hand: drag, double-click, keys, Escape mid-drag.
6. **"User menu: Sidebar width"**: tests, then the radio group.
7. **"Sidebar: icon rail"**: rail tests in `test/sidebar.test.tsx`; then `collapsible="icon"`, tooltips, `PlanningRailItem`, footer stacking, the logo mark, size and centring overrides, the panel margin override, focus rescue. Hide the expanded accounts section in the rail.
8. **"Sidebar rail: account groups open a popover"** (can be dropped): tests, including the rail pill rule; then `AccountsRail` and the `inRail` change in `AppSidebar`. If this step is dropped, keep the `inRail` change out too, so Transactions keeps the pill in the rail.
9. **"e2e: resize and rail"**: `e2e/sidebar-resize.spec.ts`; rail updates to `e2e/sidebar.spec.ts` and `e2e/a11y.spec.ts`.
10. **"Docs: resize and rail"**: `DESIGN.md` text, the PARITY row, the note in `docs/plans/sidebar-accounts-tree.md`.
11. **Checks** (no commit unless formatting changes): `pnpm format && pnpm format:check && pnpm typecheck && pnpm test`, then `pnpm -F @mt/web e2e`.

## Tests

### Unit and component

**`test/sidebar-width.test.ts`** (new)

- `clampWidth`: 255 → 256; 421 → 420; 300.6 → 301; `clampWidth(300, 200)` → 200.
- `viewportMaxWidth`: 600 → 256, 768 → 320, 868 → 420, 1280 → 420.
- `sidebarWidthCss(320)` is exactly `min(320px, max(256px, 100vw - 448px))`.
- Every preset lies within [min, max]. `presetFor(320) === '320'`, `presetFor(333) === ''`.

**`test/sidebar-state.test.ts`** (extend)

- Default `width: 320`. Round trip with `width: 260` and `open: false`.
- Valid `w`: `w:300` → 300; `w:0300` → 300; `w:100` → 256; `w:999` → 420; `w:9999` → 420.
- Invalid `w`, falls back to 320: `w:300.5`, `w:3e2`, `w:-5`, `w:`, `w:abc`, `w:0x140`, `w:12345`, `w:300:1`.
- Duplicates: `w:300,w:260` → 260.
- Open state, with `sidebar_state` as the second argument:

  | `mt_sidebar` | `sidebar_state` | Result         |
  | ------------ | --------------- | -------------- |
  | `open:0`     | `'true'`        | closed         |
  | `open:1`     | `'false'`       | open           |
  | no `open`    | `'false'`       | closed         |
  | `open:2`     | none            | default (open) |

- `serializeSidebarCookie` output contains `open:`, `w:` and `ha:`.
- `updateSidebarCookie({ width: 280 })` keeps `planning`, `hz`, `ha` and group keys, and writes `w%3A280`.
- `sidebarStateFromCookies` with both cookies in one header.

**`test/use-sidebar-resize.test.tsx`** (new; `renderHook` inside a `div[data-slot=sidebar-wrapper]`)

- **Frames:** stub `requestAnimationFrame` and `cancelAnimationFrame` with a manual queue; fire `pointermove` with `clientX` on `window`.
- **Clamping:** several moves in one frame → one style write, with the last position. Moves past the edges clamp to the minimum and `maxWidth`.
- **Commit:** no `onCommit` during moves; `pointerup` calls it once with the clamped integer, and the wrapper style then equals `sidebarWidthCss(px)`; no call when the width did not change.
- **Cancel:** `pointercancel` and Escape each restore the start value and do not commit.
- **Ignored:** a second `pointerdown` during a drag, a right-button press, a non-primary pointer.
- **Unmount mid-drag:** style reverted; `data-resizing` gone; body cursor and user-select restored; later `pointermove` and `pointerup` do nothing; pending frame cancelled.
- **Reset and keys:** `reset()` commits 320; `step()` clamps and commits.
- **Viewport:** `maxWidth` follows `innerWidth` after a `resize` event.

**`test/sidebar-resize-handle.test.tsx`** (new; inside `SidebarProvider`, `Sidebar` and a header `SidebarTrigger`)

- The separator is named "Sidebar width", with `aria-orientation="vertical"`, `tabindex="0"`, `aria-controls="app-sidebar"` (the element exists), `aria-valuemin=256`, `aria-valuemax=420`, `aria-valuenow=320`, `aria-valuetext="320 pixels"`.
- ArrowRight → 336 and `onWidthChange(336)`. ArrowLeft at the minimum stays and makes no call. Home → 256; End → 420.
- Enter: focus moves to "Toggle Sidebar"; the sidebar is collapsed and the separator gone; the trigger has `aria-expanded="false"`.
- Double-click from 260 → `onWidthChange(320)`.
- Not rendered with `defaultOpen={false}`, nor on a phone (stub `matchMedia` to match and set `innerWidth` to 375).

**`test/sidebar.test.tsx`** (extend)

- **Sidebar width in the user menu:** a "Sidebar width" group with Narrow, Default, Wide `menuitemradio`s; "Default" is `aria-checked="true"` at 320 and none is checked at 333; "Wide" calls `onWidthChange(400)`; picking a width while collapsed also expands. Not shown on a phone.
- **Rail** (`sidebar({ defaultOpen: false })`):
  - the sidebar root has `data-collapsible="icon"`;
  - the main links keep their names;
  - the rail Planning trigger has `aria-haspopup="menu"` and opens a menu with Budget, Goals, Recurring; on `/goals`, Goals has `aria-current="page"`;
  - one rail button per shown group, named by the group label ("Cash"); clicking "Cash" opens a dialog labelled "Cash" with the group total and the "Wallet" account link and balance;
  - with Hide amounts on, the popover shows "amount hidden" and no figures;
  - the user menu trigger still has the name "…, account menu".
- **The pill in the rail** (at `/transactions?accountId=a1`, `sidebar({ defaultOpen: false })`):
  - the "Cash" rail button has `data-active="true"` and `aria-current="true"`; Transactions has `aria-current="true"` and `data-active="false"`;
  - the same holds when `closedGroups` holds `cash`;
  - the account hidden as a zero balance: no "Cash" button is active, and Transactions has `aria-current="page"` and `data-active="true"`;
  - expanded again with the group closed: Transactions carries the pill (Part A's rule).
- **"Toggle Sidebar":** `aria-expanded` and `aria-controls` on desktop; on a phone, no `aria-controls`.

### e2e

**`e2e/sidebar-resize.spec.ts`** (new, 1280×900 unless noted)

1. **Drag, then reload.** Drag the separator's centre 60px right with `page.mouse` in steps. The `[data-slot=sidebar-gap]` box is 380px; the cookie has `w%3A380`. Reload with `watchHydration` (from `e2e/helpers.ts`, Part A): still 380, no hydration messages. A second context with JavaScript off renders the gap at 380px.
2. **Limits and cancel.** Far left stops at 256, far right at 420. Escape mid-drag restores the start width and leaves the cookie alone. While dragging, the gap's computed `transition-duration` is `0s` and the body `cursor` is `col-resize`; both are restored after.
3. **Keyboard.** Focus the separator: a visible ring. ArrowRight ×2 → 352, `aria-valuenow="352"`. Home → 256; End → 420. Reload: 420 kept.
4. **Double-click** from 260 → 320, cookie `w%3A320`.
5. **Width menu.** Account menu → "Wide" → 400, and "Wide" is checked when the menu opens again. "Narrow" → 256.
6. **Rail.** Set 360, press Ctrl+B. Then:
   - the gap is 64px; the separator is hidden; "Toggle Sidebar" has `aria-expanded="false"`;
   - hovering Dashboard shows a "Dashboard" tooltip;
   - Planning opens a menu and "Goals" navigates;
   - the group button opens its popover with the balance, and a click on the account navigates and closes it; that group button then carries the pill;
   - the Tab order is: logo, 5 main items, one button per group, Settings, Hide amounts, account menu. Nothing else;
   - reload: still the rail, no hydration messages;
   - Ctrl+B: expanded at 360. Clicking "Toggle Sidebar" does the same;
   - Enter on the focused separator collapses, and focus lands on "Toggle Sidebar"; Enter there restores 360.
7. **Narrow desktop.** 800×900 with cookie `w:420`: the gap is 352px and the page panel at least 440px, with JavaScript off too.
8. **Phones.** 375×812 with cookies `w:400,open:0`: no separator; the header button opens the sheet at 288px with the full tree (group labels visible); the user menu has no "Sidebar width"; the bottom bar is unchanged.

**`e2e/sidebar.spec.ts`:** the five-items check (line 36) becomes `main.locator('[data-sidebar="menu-button"]:visible')`, because the rail Planning trigger is in the DOM but hidden. Check any other test that counts `menu-button` too.

**`e2e/a11y.spec.ts`** (desktop, light and dark): focus the separator → axe ("handle focused"); Ctrl+B → axe ("icon rail"); open the rail Planning menu → axe, Escape; open a group popover → axe, Escape; open the account menu in the rail → axe, Escape; turn on Hide amounts and open a group popover → axe; Ctrl+B to restore. Phones get no new checks. If `staging` has the per-page split of this spec by then (commit `98331cd`), add these as their own tests in that style.

## Data and money

- No schema, migration, API or `LedgerDO` change. Nothing here writes to the ledger.
- The only stored data is the browser cookie `mt_sidebar`. After this PR it holds `planning`, `hz`, group keys, `ha:<0|1>`, `open:<0|1>` and `w:<int>`. Not `HttpOnly` (the browser writes it); no personal data. One year, `SameSite=Lax`, as today.
- Amounts stay big.js TEXT decimals. The rail popover reuses `GroupTotal` and `AccountRows`, so totals come from `lib/account-groups.ts` (big.js) and print through `Money`, masked when amounts are hidden.
- Sidebar widths are UI pixels, not money, so plain integers are right there.

## Risks

- **React overwrites the drag's DOM write, or they drift.** The hook writes the exact committed string before `setState`, and the start string on cancel. Caught by the hook tests and e2e 1.
- **Hydration mismatch.** Possible sources: `viewportMax`, `isMobile`-dependent attributes, the ⌘/Ctrl text and the rail pill rule. All start from server-safe values or cookie values both sides read; the rest change in effects or in menus that mount on open. Caught by `watchHydration` in the resize and rail specs.
- **CSS specificity.** The transition-off and panel-margin overrides must outrank shadcn's classes. Caught by e2e 2 (computed transition) and e2e 6 (rail gap). A shadcn update to `ui/sidebar.tsx` could break them.
- **Hidden controls still focusable in the rail.** shadcn only fades `SidebarGroupLabel` (`opacity-0`). A missed wrapper leaves invisible controls in the Tab order. Caught by the Tab-order check in e2e 6 and the axe rail run.
- **Duplicate menu buttons in the DOM** (hidden rail parts) can break locators that count elements. Known case: `e2e/sidebar.spec.ts:36`.
- **Two pills or none in the rail.** If the `inRail` rule and `AccountsRail`'s `isActive` disagree, the rail shows two pills or none. Caught by the rail pill unit tests and e2e 6.
- **Popover contrast.** The group popover uses `bg-sidebar`, so rows, hover and pill keep the sidebar tokens that `tokens.test.ts` already checks. axe covers it.
- **No mark asset.** `public/brand/` has only the lockups and the favicon tile. Step 7 adds the cropped mark.

## Acceptance

- [ ] At 1280px, dragging the sidebar edge resizes it live between 256px and 420px. The page panel follows with no transition lag, and no text gets selected.
- [ ] The width is saved as `w:<int>` on release only, survives a reload and is right in server HTML. No hydration warnings.
- [ ] Escape or pointercancel mid-drag restores the old width and writes nothing.
- [ ] Double-click on the edge resets to 320px.
- [ ] The edge is a focusable separator named "Sidebar width" with min, max, now and text values, a 3px focus line, Left/Right in 16px steps, Home/End to min and max, and Enter collapsing to the rail with focus on "Toggle Sidebar".
- [ ] The account menu offers "Sidebar width": Narrow, Default, Wide (desktop only).
- [ ] Below 868px the sidebar never leaves the page panel under 440px, on first paint too.
- [ ] Ctrl/Cmd+B and the header button toggle the rail; the header button exposes `aria-expanded`.
- [ ] The rail is 64px in total: the logo mark; five main items with tooltips; Planning opening a menu of Budget, Goals, Recurring; one type-icon button per account group, each opening a popover with the group total and account balances; Settings, Hide amounts and the account menu; no resize handle.
- [ ] In the rail, exactly one item carries the pill: on a filtered Transactions page, the account's group button (or Transactions when the account has no group button).
- [ ] Expanding restores the saved width. The rail state survives a reload, for a year.
- [ ] Account groups, "Hide zero balances" and Planning keep their state across collapse and expand.
- [ ] Phones (below 768px): the sheet at 18rem with the full tree, the account menu without "Sidebar width", no handle, no rail.
- [ ] axe (WCAG 2.2 AA, light and dark) passes for: handle focused, the rail, the rail Planning menu, a rail group popover, and the account menu in the rail.
- [ ] No file in `apps/web/src/components/ui/` changed. No raw palette colour or `dark:` colour class added (`test/colour-rules.test.ts` passes).
- [ ] `DESIGN.md`, `PARITY.md` and the old plan's note are updated.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test` and `pnpm -F @mt/web e2e` pass.

## DESIGN.md text (step 10)

The owner decided the minimum width (256px) and the rail width (64px).

**Components → Navigation → Sidebar.** Replace the first bullet ("shadcn `Sidebar variant="inset"`, 20rem wide … No icon rail: Ctrl/Cmd+B hides it.") with:

> - shadcn `Sidebar variant="inset" collapsible="icon"`. 320px (20rem) wide by default on desktop; the phone sheet keeps shadcn's 18rem.
> - **Resizable from 768px:** drag the right edge between 256px and 420px, never leaving the page panel under 440px; double-click resets to 320px. The edge is a `separator` named "Sidebar width": Left/Right 16px, Home/End min/max, Enter collapses (APG window splitter). The account menu's "Sidebar width" sets Narrow 256, Default 320 or Wide 400 without dragging. Remembered per browser in `mt_sidebar`.
> - **Resize handle:** an 8px hit area in the frame gap with a 2px line in its middle. Invisible at rest; `line-control` on hover (after 150ms); `brand` while dragging; a 3px line in the `focus` colour on keyboard focus.
> - **Icon rail:** Ctrl/Cmd+B or the header's sidebar button collapse it to a 64px rail; expanding brings back the saved width. Icons stay where they were (24px from the edge), so only the labels go. In the rail: the logo mark; the main items with tooltips; Planning opens a menu; each account group is its type icon and opens a popover with its total and accounts; then Settings, Hide amounts and the account menu. No resize handle. Rail buttons are 36px (44px on touch) and take the current pill.
> - Phones: a sheet, never a rail or a handle.

**The current page** bullets: after the "Transactions filtered to an account" bullet (Part A wording), add:

> - In the icon rail, account rows are not on screen, so the account's group button carries the pill and `aria-current="true"`, as Planning does for its pages. Transactions is then its section. If the account has no group button, Transactions keeps the pill.

**Header:** the sidebar toggle shows "Collapse sidebar" or "Expand sidebar" (with ⌘B or Ctrl+B) as a tooltip and exposes `aria-expanded`.

**Account menu** bullet: add "Sidebar width (Narrow, Default, Wide, each with its pixel width; desktop only)" between the email and "Sign out".

**Nav growth rule** bullet: "the bottom bar goes to its first child" becomes "the bottom bar and the rail go to its first child".

## PARITY.md row (step 10)

In section 11 of `docs/cloudflare-port/PARITY.md`, below Part A's rows. Polish, ASCII only. Run `pnpm format` afterwards to realign the table.

```
| Sidebar: zmiana szerokosci przeciaganiem krawedzi (256-420 px, domyslnie 320, zapis w ciasteczku), pasek ikon (Ctrl/Cmd+B) z grupami kont w okienkach z saldami | Zrobione | - | `components/sidebar-resize-handle.tsx`, `hooks/use-sidebar-resize.ts`, `lib/sidebar-width.ts`; ponad upstream: klawiatura (separator wg APG) i wybor szerokosci w menu uzytkownika (WCAG 2.5.7); na telefonie bez zmian |
```

## Note in the old plan (step 10)

In `docs/plans/sidebar-accounts-tree.md`, under the bullet "**No icon rail.**" (line 472), add: "Superseded by `docs/plans/sidebar-rail-resize.md`: the sidebar now collapses to an icon rail with account groups in popovers."
