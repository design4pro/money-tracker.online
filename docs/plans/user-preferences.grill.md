# Grill: user preferences (roadmap 2.6)

Task branch: `feat/user-preferences`. Sources: `docs/plans/moneymatter-gap-roadmap.md` Phase 2 item 6,
`docs/plans/moneymatter-demo-parity.md` C5 (and its dependants C6, C7, D3, H2), `docs/plans/analytics-category-monthly.md`
(the `categoryIds` seam), `docs/cloudflare-port/PARITY.md` section 1 ("User preferences", P1 / S).

## Facts found (not decisions)

- `user_settings` (D1, `packages/db/src/schema/user-settings.ts`) has typed columns `base_currency_code` and
  `include_credit_limit_in_stats`; `user_currencies` is its own table. Latest migration is `0011_milky_redwing.sql`.
- Endpoints in `apps/api/src/routes/currencies.ts`: `GET /settings` (all of it plus the base currency change status),
  `PUT /settings` (base currency, through `LedgerDO`, ADR-0004), `PATCH /settings` (only `includeCreditLimitInStats`,
  fields sent change, plain D1 upsert), `PUT /settings/currencies` (replace list).
- `LedgerDO` writes `user_settings` with an upsert that sets only `base_currency_code`, so a column added beside it is
  not overwritten by a base currency change.
- Backup (`lib/user-data.ts`, `BACKUP_VERSION = 1`) exports the whole `user_settings` row; restore (`lib/restore.ts`,
  inside `LedgerDO`) deletes and reinserts it, copying column values as they are in the file, without validation.
  Ids are not remapped on restore, so category ids in a backup stay valid.
- Per-browser state lives in the `mt_sidebar` cookie (`apps/web/src/lib/sidebar-state.ts`): sidebar open and width,
  Planning open, closed account groups, Hide zero balances, Hide amounts. It is a cookie so the server renders the
  same first paint. Theme (H1) is blocked on Q5 of the demo-parity plan and planned as a cookie.
- Watchlist seam (2.5): `GET /analytics/spending-by-category/monthly?categoryIds=a,b` takes at most
  `MAX_WATCHED_CATEGORIES = 20` ids; an empty or absent list means "server picks top 5 roots" (`selection: 'top'`);
  unknown or foreign ids are dropped silently, so a chosen list whose ids are all gone returns `selection: 'chosen'`
  with no rows. An explicitly empty chosen list cannot be expressed in the query.
- Dashboard widgets are a fixed `DashboardWidgetId` union and a `DASHBOARD_LAYOUT` with hand-tuned per-widget grid
  classes (`apps/web/src/components/dashboard/dashboard-grid.tsx`).
- Upstream (`legacy/moneymatter/packages/backend/src/models/user-settings.model.ts`): one JSONB `settings` column with
  a big zod schema; `PATCH` deep-merges and replaces arrays wholesale; no `.default()` in the patch schema so a merge
  never writes defaults over stored values; unknown widget column ids are dropped client-side on read. Watched
  categories live in the dashboard widget's own config (`dashboard.widgets[i].config.selectedCategoryIds`); FIRE has
  its own `fire` slice. Upstream also stores per-user `hideZeroBalances`; here it is per browser.
- D1 already runs SQLite JSON functions in production code (`json_extract` in `packages/ledger/src/cas.ts`, which relies
  on malformed JSON raising an error). `json_set`/`json_remove` on a malformed stored document would raise the same
  way, so one bad document would make every later write fail.
- Restore (`lib/restore.ts`) copies every known `user_settings` column through `reviveRow` without checking values, so
  a new `preferences` column travels in backups with no code change; a backup without it gets the column default.
- The watchlist roll-up sends a row to its nearest chosen ancestor-or-self: with a parent and its child both chosen,
  the child's spending stays on the child's row (`rollUp` in `apps/api/src/lib/category-spending.ts`). Any category
  id, root or child, archived or not, counts as known.
- `validate()` (`apps/api/src/lib/validation.ts`) answers 422 `validation_error`. There is no request body limit in
  the API today.
- The dashboard loader already fetches `GET /settings`; the watchlist is fetched with `categoryIds` only when given.

## Decisions

1. Three-way rule: **Settings** change what a figure means and stay typed; **Preferences** change only what is shown
   and follow the user to every device; per-browser state stays in the browser. Glossary term **Preferences**, with
   "Settings" avoided for these. (auto-accepted) Recorded in ADR-0005.
2. Storage: one migration adding `user_settings.preferences TEXT NOT NULL DEFAULT '{}'`, a JSON object. (user)
3. Nothing existing moves in 2.6: base currency, credit-limit flag and currencies stay typed; Hide amounts and sidebar
   state stay per-browser cookies. (user)
4. Preference writes go straight to D1, not through `LedgerDO`. (auto-accepted)
5. `PATCH /settings/preferences`: each top-level key sent replaces that key whole, `null` resets it to its default,
   unsent keys are untouched, last write wins per key, the response is the full preferences. (user)
6. Reads fill every key with its default; a read never creates a row. (auto-accepted)
7. Strict writes (422), lenient reads per key, no version number, keys are only added. (auto-accepted)
8. Stale ids stay in storage and are dropped when read. (auto-accepted)
9. + 10. 2.6 ships `watchedCategoryIds` (1 to 20 unique ids, ordered; unset or `null` means the server's top 5; an
   empty list is refused; if none of the chosen ids exists any more, the top 5 come back), the web wiring to the
   watchlist, and a minimal "Choose categories" multi-select with "Reset to top categories". Dashboard layout and FIRE
   keys come with 2.7 and 2.8. (user)
11. The request body and the stored document are each capped at 16 KB of JSON, plus per-key limits. (user)

ADR-0005 records 1 to 8 and 11: hard to reverse (data would need migrating out of the JSON), surprising beside typed
columns, and chosen over typed columns and a key-value table.

## Rejected options

- A typed column per preference; a key-value preferences table; upstream's deep-merged JSONB blob (Q2, ADR-0005).
- Moving Hide amounts or sidebar state into preferences (Q3).
- Writing preferences through `LedgerDO` (Q4).
- `PUT` of the whole document (Q5): two tabs editing different keys would overwrite each other.
- A version number with migrations on read (Q7).
- Pruning ids from preferences when a category is deleted (Q8).
- Shipping only the key without a picker, or the layout and FIRE keys now (Q9, Q10).

## Shared language

- **Preferences** and **Settings** added to `GLOSSARY.md` (section "Settings and preferences"); per-browser choices
  are described there as neither.
- **Watched categories** sharpened: one to twenty, in the user's order, a preference, top 5 when none is chosen or none
  of the chosen exists any more.

## Rounds

### Round 1 (answered)

1. Preferences vs settings: the dividing rule and the glossary term. Yes. (auto-accepted)
2. Storage: one JSON TEXT column `preferences` on `user_settings`. User: "JSON column (Recommended)".
3. Existing settings stay where they are. User, in the storage answer.
4. Plain D1 writes, not `LedgerDO`. Yes. (auto-accepted)
5. Write semantics. User: "PATCH per key (Recommended)".
6. Read semantics. Yes. (auto-accepted)
7. Evolution: strict write, lenient read, no version number. Yes. (auto-accepted)
8. Stale ids kept in storage, dropped on read. Yes. (auto-accepted)
9. + 10. Scope and watched categories. User: "Key + picker (Recommended)".
11. Limits. User: "16 KB cap (Recommended)".

### Round 2 (asked)

1. Where watched categories are resolved, and the all-stale fallback.
2. Read endpoint: `GET /settings/preferences`, `GET /settings` unchanged.
3. What a write checks in `watchedCategoryIds`.
4. The atomic per-key write in D1 and how the 16 KB caps are enforced.
5. Backup and restore of preferences.
6. Which categories the picker offers, and in what order they are saved.
7. Where the picker lives and how it saves.
