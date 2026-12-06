# Dashboard: Customize (widgets on and off, order)

| Branch                     | Cut from         | PR into   | Roadmap                                                  |
| -------------------------- | ---------------- | --------- | -------------------------------------------------------- |
| `feat/dashboard-customize` | `origin/develop` | `develop` | Phase 2.7 (`moneymatter-gap-roadmap.md`), parity item C6 |

## Assumptions (decided without an interview)

1. **Shape of the preference.** One new key, `dashboardLayout: { order: string[]; hidden: string[] }`, default `null`. `null` means the default layout: every widget on, in `DASHBOARD_LAYOUT` order (`dashboard-grid.md` decision 5). No D1 migration: it lives in `user_settings.preferences` (ADR-0005).
2. **The API checks the shape, not the widget names.** An id is a kebab slug (`^[a-z0-9]+(-[a-z0-9]+)*$`, at most 40 characters), each list holds at most 32 ids and does not repeat one, and the object is strict (`order` and `hidden` are both required, and no other field is allowed). The list of widgets lives in the web app. Any client therefore stays compatible with any API version.
3. **The web app resolves the stored value leniently.** It drops ids it does not know, keeps the first copy of a repeated id, and appends known widgets missing from `order` at the end, in default order and turned on. Hidden ids that are not in `order` are still honoured. The client saves the complete, resolved list, so a stored layout only ever holds ids that client knew.
4. **Draft, then Save.** The sheet edits a draft, and the grid behind it stays as it is. Save writes the draft and Cancel throws it away. This follows the "Checklists in a dialog" pattern (DESIGN.md): Save is disabled, with a reason, when nothing changed or when every widget is off. At least one widget must stay on.
5. **Reset to default** sends `dashboardLayout: null` at once, closes the sheet and reloads the data. It shows only while a layout is stored, as "Reset to top categories" does in the watchlist picker.
6. **Placement.** The tuned grid places in `DASHBOARD_LAYOUT` (col-start, row-start, row-span) only fit the default order with every widget on. Any other layout uses a "flow" placement: the same column spans with no explicit start or row-span, every card `self-start`, and no `grid-rows-[…]` template, so the widgets fill the grid in the user's order with no holes forced by fixed positions. The DOM order is the visual order, so the grid never uses `grid-flow-dense`.
7. **"Add category" appears once.** Here the demo's duplicate "Add category" corresponds to the watchlist's "Choose categories" action. It stays in the widget header only: the sheet does not repeat it, and when the watchlist is off the action is gone too.
8. **Hidden widgets are not rendered, but their data is still loaded.** Skipping the loader calls for hidden widgets is out of scope.
9. **Sheet side:** bottom on phones (`useIsMobile`, below 768px) and right from 768px.

## Goal

A "Customize" button in the Dashboard header opens a sheet that lists every widget. Each widget has a switch that turns it on or off, plus "Move up" and "Move down" buttons. Everything works with the keyboard, and there is no drag-and-drop. The chosen layout is saved as a preference, so it follows the user to every device and survives backup and restore. "Reset to default" brings back every widget in the default order. When nothing is stored, every widget shows, in the default order.

## Steps (one commit each)

1. **`feat(shared): dashboardLayout preference`**: `packages/shared/src/preferences.ts`. Add `dashboardLayout` to `PREFERENCE_KEYS` with the schema from assumption 2, and `MAX_DASHBOARD_WIDGETS = 32`. Add `dashboardLayout: null` to `PREFERENCE_DEFAULTS`. Because the patch, the lenient read and the backup all walk `PREFERENCE_KEYS`, routes, export and restore need no code change. Update the assertions that list the whole document in `apps/api/test/preferences.test.ts` and `apps/api/test/api.test.ts`.
2. **`feat(web): dashboard layout model`**: new `apps/web/src/lib/dashboard-layout.ts`, a pure module with:
   - `DASHBOARD_WIDGETS`, `{ id, title }[]` in default order. `DashboardWidgetId` moves here from `dashboard-grid.tsx`, and the titles match the `WidgetCard` titles.
   - `resolveLayout(stored)`, which returns `{ id, visible }[]` (assumption 3).
   - `toPreference(resolved)`, which returns `{ order, hidden }`.
   - `isDefaultLayout(resolved)`.
   - `move(resolved, id, -1 | 1)` and `setVisible(resolved, id, on)`.
   - `saveBlocker(opening, draft)`, which returns `null`, `'Turn on at least one widget to save.'` or `'Change the layout to save.'`.
3. **`feat(web): grid follows the saved layout`**:
   - Changes to `components/dashboard/dashboard-grid.tsx`:
     - `DASHBOARD_LAYOUT` gains a literal `flow` class string per widget: its `col-span` classes plus `self-start`, with no `col-start`, `row-start` or `row-span`.
     - `DashboardGrid` takes `layout`. It renders only the visible widgets, in the layout's order. For the default layout it uses `place` and the row template; for any other layout it uses `flow`.
   - `server/api.ts`: add `getPreferencesFn`, which falls back to `PREFERENCE_DEFAULTS` when the call fails.
   - `routes/_app/dashboard.tsx`: load the preferences in the existing `Promise.all`.
   - `dashboard-view.tsx`: pass `resolveLayout(preferences.dashboardLayout)` down to the grid.
4. **`feat(web): Customize sheet`**: new `components/dashboard/dashboard-customize.tsx`, built with shadcn `Sheet` and `Switch`, both already in `components/ui`. The header gets an outline "Customize" button (`SlidersHorizontal` icon). Below 640px it shares the title row and `MonthNav` keeps its own line; from 640px it sits after `MonthNav`. The sheet holds:
   - Title "Customize dashboard" and description "Choose which widgets show and in what order."
   - An `<ol aria-label="Widgets">` with one row per widget, in a bordered box that scrolls inside itself (the checklist rules in DESIGN.md: 36px rows, 44px on touch screens). Each row holds:
     - a `Switch` labelled with the widget title ("Net worth"), which does not show the word "Hidden" in its label;
     - icon buttons "Move Net worth up" and "Move Net worth down". The first and last rows disable the move that is not possible.
   - **Focus after a move.** Focus stays on the button that was pressed and follows the row. When that button becomes disabled (the row reached the top or the bottom), focus goes to the row's other move button.
   - **Live region.** A polite live region says "Net worth moved to position 2 of 10."
   - **Footer.** Save (primary), Cancel (outline), and Reset to default (outline, `sm:ml-auto`, only when a layout is stored). Save points to the reason line with `aria-describedby`.
   - **Saving.** Save sends `PATCH /api/settings/preferences { dashboardLayout: toPreference(draft) }` and then calls `router.invalidate()`.
   - **A failed save** shows the toast "Could not save the dashboard layout. Try again." The sheet stays open and keeps the draft.
   - **On close,** Escape or Cancel discards the draft, and focus returns to "Customize".
5. **`docs: Customize`**:
   - DESIGN.md: a "Customize sheet" section (shape, focus rules, side by breakpoint).
   - GLOSSARY.md: a "Dashboard layout" entry (a preference: which widgets show and in what order; its default is every widget, in the default order).
   - PARITY.md: mark the custom layout done in the "User preferences" and "Dashboard widgets" rows.

## Tests

**Seams:** the main seam is the pure `lib/dashboard-layout.ts`, which holds all the leniency logic. Behind it sit the existing HTTP seam `GET/PATCH /settings/preferences` with the backup, and Playwright on `/dashboard`.

- **Unit, shared** (`packages/shared/test/preferences.test.ts`, step 1):
  - The patch accepts a valid layout and `null`.
  - The patch rejects: a missing `hidden`, an extra field, `"Net Worth"`, an id of 41 characters, a repeated id, 33 ids, and a string instead of an object.
  - `readPreferences` turns a corrupt `dashboardLayout` into `null` and keeps `watchedCategoryIds`.
  - `WORST_CASE` gains 32 + 32 ids of 40 characters each, and the whole document stays under 16 KB.
- **API** (`apps/api/test/preferences.test.ts`, `api.test.ts`, step 1):
  - GET with nothing stored returns `dashboardLayout: null`.
  - PATCH stores the layout and leaves `watchedCategoryIds` untouched. A PATCH with both keys stores both. `null` resets the layout.
  - 422 for the bad shapes above.
  - A backup round trip keeps `dashboardLayout`.
  - Restoring a backup whose `dashboardLayout` is invalid drops only that key, and the restore still answers 201.
- **Unit, web** (`apps/web/test/dashboard-layout.test.ts`, step 2):
  - `null` gives every widget, on, in default order.
  - Unknown ids are dropped and repeated ids are kept once.
  - A known widget missing from `order` is appended, on.
  - A hidden id that is not in `order` is honoured.
  - `toPreference(resolveLayout(x))` round-trips.
  - `move` does nothing at the edges.
  - `isDefaultLayout`.
  - Both `saveBlocker` messages.
- **Unit, web, step 3** (`dashboard-widgets.test.tsx`): the grid renders visible widgets in layout order and leaves out hidden ones. The default layout uses `place`. A custom layout's classes contain no `col-start`, `row-start` or `row-span`, and every `flow` string is literal.
- **Unit, web, step 4** (`dashboard-customize.test.tsx`):
  - Pressing "Move Cash flow up" twice moves the row and keeps focus on that button, then on "Move Cash flow down" at the top.
  - The live region text.
  - The switch toggles with Space.
  - Save is disabled with the right reason in each case.
- **E2E** (`apps/web/e2e/dashboard-customize.spec.ts`, a fresh user per test as in `watchlist-picker.spec.ts`, at 1280 and at 375):
  1. On a first visit every widget shows in the default order, and the sheet lists them all switched on.
  2. Turning Budget off, moving Cash flow to the top and saving changes the grid. The layout survives a reload and a new page load.
  3. Keyboard only: Tab to Customize, Enter, move a widget, Space on a switch, Save. A second run ends with Escape: the draft is discarded and focus is back on Customize.
  4. Reset to default restores every widget in the default order, and the Reset button is gone.
  5. With every switch off, Save is disabled and the reason shows.
  6. A failed PATCH (route returns 500) shows the toast, and the sheet stays open with the draft.
  7. A stale stored layout, seeded through the API (`{ order: ['ghost', 'budget'], hidden: ['ghost', 'goals'] }`), shows Budget first, the rest in default order, Goals hidden, and no error.
  8. "Choose categories" appears exactly once on the dashboard and never inside the sheet. With Categories watchlist off, it does not appear at all.
  9. At 375 the sheet opens from the bottom, Save is visible without scrolling the page, and nothing overflows sideways. At 1280 it opens on the right.
  10. With the sheet open, axe finds no WCAG 2.2 AA violations, at both widths.
  11. The existing `dashboard-layout.spec.ts` and `dashboard.spec.ts` still pass with nothing stored.

Out of scope: widget sizes (1x1, 2x1 and so on), drag-and-drop, skipping data loads for hidden widgets, and a per-device layout.
