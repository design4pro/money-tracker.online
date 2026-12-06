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

## Decisions

(none yet)

## Rejected options

(none yet)

## Shared language

Pending round 1, Q1: "Preferences" vs "Settings".

## Rounds

### Round 1 (asked)

1. Preferences vs settings: the dividing rule and the glossary term.
2. Storage: one JSON TEXT column `preferences` on `user_settings`.
3. Existing settings stay where they are (typed columns; per-browser cookie state).
4. Plain D1 writes, not `LedgerDO`.
5. Write semantics: `PATCH /settings/preferences`, top-level keys replaced whole, `null` resets a key, last write wins.
6. Read semantics: `GET` returns every key filled with its default; no row is created by a read.
7. Evolution: strict write, lenient read, no version number.
8. Stale ids are kept in storage and dropped by the consumer.
9. Scope of 2.6: `watchedCategoryIds` key plus the web wiring and a minimal picker; layout and FIRE keys come with 2.7
   and 2.8.
10. Watched categories: key name, limits, and what "none chosen" means.
11. Limits: payload size cap.

### Waiting for round 2

- Backups carry preferences and restore validates them with the lenient read (depends on Q2 and Q7).
- How the atomic per-key write is done in D1 (depends on Q2 and Q5).
- Whether 2.6 needs a `GLOSSARY.md` entry beyond the term from Q1, and whether any decision earns an ADR (Q2 is the
  candidate if the user picks something other than the roadmap's JSON column).
