# Trackers: auto-add or hand-picked, used % (demo parity E4)

Task E4 of `docs/plans/moneymatter-demo-parity.md`, PARITY section 10. Owners: porter, implementer (designer reviews
steps 6 to 8). Opus: a D1 migration and money arithmetic. Two PRs into `develop`: **PR 1** API, migration and data
(steps 1 to 5) on `feat/trackers`; **PR 2** UI and docs (steps 6 to 9) on `feat/trackers-ui`, cut from
`origin/develop` after PR 1 merges. The remote D1 migration is the user's action.

Upstream (`legacy/moneymatter`, read-only: backend `services/trackers/{stats,create-tracker,edit-tracker,
add-transactions-to-tracker,remove-transactions-from-tracker}.ts`, `services/trackers/rules/sync-tracker-rules.ts`,
`services/trackers/tracker-rules-spec.e2e.ts`, `tracker-lines-category-delete.e2e.ts`; frontend
`pages/trackers/{tracker-time-status,utilization-classes}.ts`) is the behaviour spec only; the code is new. Files that
port a rule start with `// Follows MoneyMatter's trackers (AGPL-3.0, see NOTICE.md).`

## Goal

On a new Planning page, Trackers, the user watches spending over a date range: a tracker either **auto-adds** the
transactions in its categories, or holds **hand-picked** transactions the user adds from the transactions list. Each
tracker shows its dates, how many transactions it holds, what they add up to and, with a limit, the **used %** in a
`Meter`. Over 100% the row prints the share ("114%"), "Over limit" and Left with its minus sign ("−$69.05"), so colour
is never the only carrier. Names are the last text to truncate (DS1).

## Rules

- **Tracker.** Name trimmed, 1 to 200 (duplicates allowed, as upstream). Optional `startDate` and `endDate`
  (`YYYY-MM-DD`, inclusive, UTC days like the budget's months; `startDate <= endDate` or 422). Optional limit: a
  positive decimal with its currency (the base currency when set). `autoAdd` with at least one category (422
  `tracker_needs_category` otherwise). Archived trackers keep their figures and list last.
- **Members.** A transaction is a member when (a) it is **hand-picked** (a link row, not excluded; the date range does
  not apply), or (b) the tracker auto-adds and the transaction, or one of its splits, is in a tracker category **or a
  descendant of one** (as budget lines), its day is inside the range (open ends unbounded), and it is not excluded.
  **Removing** a member stores an exclusion (`excluded = 1`) so auto-add never brings it back; adding it again clears
  the exclusion. Transfer legs cannot be added (422 `transfer_not_allowed`) and never auto-add. Membership is
  computed live on every read: no sync job, no cron.
- **Counted rows.** Members filtered by the `countedTransactions` rules (no planned, trashed, transfer, excluded
  rows or excluded accounts), amounts by `refAmount` in the base currency. A split transaction that is a member only
  through auto-add counts only its parts in the tracker's categories (`allocateRefAmount`, PARITY sections 4 and 11);
  a hand-picked one counts whole, once, even if it also matches. A trashed member drops out of the figures and comes
  back on restore; a permanent delete removes its link (FK cascade).
- **Figures** (`packages/shared/src/trackers.ts`, big.js on TEXT decimals, AGPL note). `expenses` and `income` sum
  the counted rows; `spent = expenses − income` (signed: refunds, which are income in the tracker's categories, lower
  it; a hand-picked income counts whatever its category); `used = max(0, spent)`. With a limit `L` in the base
  currency: `usedPercent = percentOf(used, L)` (`budget-pace.ts`, half up to one decimal), `left = L − used` (signed),
  `over = left < 0`. A limit in another currency converts at the latest stored rate (as goals, `lib/rates.ts`); no
  rate: `usedPercent` and `left` are `null` with `rateMissing: true`. No limit: `usedPercent`, `left` null.
- **Time status** (browser, local date, `lib/local-date.ts`): Active ("Last day", "1 day left", "{n} days left", none
  without an end), Upcoming ("Starts today", "Starts tomorrow", "Starts in {n} days"), Ended, No dates. List order:
  Active, Upcoming, No dates, Ended, then Archived; within a group by `createdAt, id`.

## Steps (one commit each)

1. **Schema and migration.** `packages/db/src/schema/trackers.ts` (export from `index.ts`): `trackers` (`id()`,
   `user_id`, `name`, `auto_add` integer boolean default false, `start_date`, `end_date` text null, `limit_amount`
   `money()` null, `limit_currency_code` text null FK `currencies.code`, `archived_at` timestamp null, `createdAt()`,
   `updatedAt()`, index on `user_id`); `tracker_categories` (`tracker_id` FK cascade, `category_id` FK categories
   cascade, PK both, index on `category_id`); `tracker_transactions` (`tracker_id` FK cascade, `transaction_id` FK
   transactions cascade, `excluded` integer boolean default false, PK both, index on `transaction_id`).
   `pnpm -F @mt/db generate` makes migration 0020 (regenerate if another lands first). Check the SQL: only `CREATE
   TABLE` and `CREATE INDEX`; no `ALTER` of an existing table, no `__new_*` rebuild and no `PRAGMA foreign_keys=OFF`
   dance, which would cascade-delete transactions' children. `GLOSSARY.md`: **Tracker**, **Auto-add**,
   **Hand-picked**, **Used (share)** (rules above in plain words; _Avoid_: budget, spending limit).
2. **Shared types and pure helpers.** `packages/shared/src/trackers.ts`: zod `trackerBody` (`name`, `autoAdd`,
   `categoryIds` max 100, `startDate`, `endDate`, `limit` `{ amount, currencyCode } | null`), `trackerPatchBody`
   (partial, refine non-empty, `archived`), `trackerTransactionsBody` (`transactionIds` 1 to 100);
   `trackerFigures({ rows, limit, rate })` → `{ expenses, income, spent, usedPercent, left, over, rateMissing }`.
   `index.ts`: `TrackerDto { id, name, autoAdd, categoryIds, startDate, endDate, limit, archived, count, expenses,
   income, spent, usedPercent, left, over, rateMissing, baseCurrencyCode }`. `transaction-filters.ts`: `trackerId`.
3. **Routes** (`apps/api/src/routes/trackers.ts`, mounted like `groups.ts`; every query scoped by `user_id`; plain D1
   writes, as groups: trackers store no transaction money). `GET /trackers` (all, one membership query for the
   request, not one per tracker); `GET /trackers/:id`; `POST /trackers` → 201; `PATCH /trackers/:id`;
   `DELETE /trackers/:id` → 204 (transactions stay); `POST /trackers/:id/add` and `/remove` with
   `{ transactionIds }` → the tracker (idempotent; another user's or unknown transaction 404). Another user's
   tracker or category → 404. `lib/tracker-members.ts` owns the membership SQL (rule category ids expanded with
   `category-tree.ts` in the Worker and bound as one `json_each` parameter); `GET /transactions` and
   `/transactions/summary` filter by `trackerId` through it. **Category delete re-pointing**
   (`routes/categories.ts`, in the same batch): with `replaceWith=<id>`, `INSERT OR IGNORE` the replacement into
   every tracker of the user holding the deleted category before the delete (the cascade then drops the old row);
   with `none` the cascade drops it and an auto-add tracker left without categories still loads, matching nothing.
4. **Backup, deletion, sample data.** `lib/user-data.ts` exports and deletes `trackers` (children through tracker
   ids, deleted by cascade); `lib/restore.ts` `TABLES`: `trackers` after categories and transactions, then
   `trackerCategories`, `trackerTransactions`, dropping links to transactions missing from the file (as
   `dropOrphanGroupItems`); older files without the keys restore as before; backup version stays 1.
   `lib/sample-data.ts`: "Groceries" auto-add over the last 30 days with a limit it uses about 70% of, "Eating out"
   auto-add with a limit below its spend (over 100%), "Weekend in Kraków" hand-picked (4 transactions, PLN and EUR,
   no limit, no dates).
5. **PR 1 docs.** PARITY section 10: row "Trackers: auto-add by category or hand-picked, date range, limit, used %"
   In progress (API done, UI in PR 2).
6. **Page and nav** (designer reviews). `PLANNING_LINKS`: Trackers (`Gauge` icon) between Goals and Recurring at
   `/trackers` (Open decision 1); the command palette follows from `PAGE_LINKS`; Planning stays one item with
   children (DS10), the bottom bar still opens Budget and is current on all four Planning pages. New
   `routes/_app/trackers.tsx` (`SectionNav` Planning, h1 "Trackers") and `components/trackers-panel.tsx`: toolbar
   "New tracker" (`FormDialog`: Name, "Add transactions automatically" `Switch`, categories, dates, limit with
   currency `NativeSelect`) and a `ToggleGroup` filter All / Auto-add / Hand-picked with counts; group headings
   (Active, Upcoming, No dates, Ended, Archived). `RowActions`: Edit, View transactions
   (`/transactions?trackerId=`), Archive or Unarchive, Delete ("Delete tracker {name}? Its transactions stay.").
7. **Rows, DS1 and the over-limit state.** Progress shape (DESIGN.md "Tables and lists"): name on line 1 alone
   (truncates only past the row, `title` whole); line 2 holds the "Auto-add" badge (`secondary`), the time status
   badge (`outline`), then the caption "{dates} · {n} transactions" (the caption truncates first; badges `shrink-0`);
   a `Meter` with "114%" in its 4rem box; the result line: "Spent" and `Money`, and with a limit "Left" and `Money`
   signed. Over: the Meter full in `chart-expense`, the status slot "Over limit" (`text-danger`), Left "−$69.05".
   `rateMissing`: box "—", caption "No rate for {code}". Hide amounts as the Dashboard's Budget widget (bar empty,
   box empty, "Over limit" goes, nothing moves). Empty state: "No trackers yet. Create one to watch spending over a
   date range." Tracker time status helper `lib/tracker-status.ts` (AGPL note).
8. **Hand-picking in the transactions list.** `bulk-actions.tsx`: "Add to tracker" (dialog with a `NativeSelect` of
   non-archived trackers) and, while `trackerId` is set, "Remove from tracker"; `active-filters.tsx` chip "Tracker:
   {name}"; the filter bar keeps `trackerId` like `groupId`. `DESIGN.md`: the Tracker row shape and four Planning pages.
9. **PR 2 docs.** PARITY section 10: the row Done (files named); new Missing rows: "Tracker lines (per-category
   limits inside a tracker)" P2/M, "Limit kinds: income target and income cap" P2/S, "Tag rules" P2/S, "Smart scan,
   suggestions, rejected list" P3/M, "Duplicate, logo, sharing, archive prompt" P3/S, "Dashboard Trackers widget"
   P2/S, "Tracker detail page with statistics" P2/M. Demo parity: E4 **Done**, inventory row "Trackers" present.

## Tests (red first)

- **Step 1** `packages/db/test/schema.test.ts`: 0020 applies to a database holding transactions, splits, categories
  and group items and keeps every row; deleting a tracker drops its links and categories, not its transactions;
  deleting a transaction drops its link; deleting a category drops its tracker rows.
- **Step 2** `packages/shared/test/trackers.test.ts`: USD base with EUR and PLN rows by `refAmount` (10.10, 5.05,
  0.1 + 0.2 → "0.3", string equality); a refund lowers spent; income above expenses → used 0, spent negative, 0%;
  limit null → null; 114% exactly (e.g. 469.05 of 411.45 → 114.0), half up at one decimal (1 of 3 → 33.3, 2 of 3 →
  66.7, 0.05% edge); limit in EUR with a rate (≈) and without (`rateMissing`); `trackerPatchBody` refusals.
- **Steps 2 and 3** `apps/api/test/trackers.test.ts` (workers pool, **the main seam**): CRUD and validation (name
  1/200/201, start after end 422, auto-add without category 422, limit 0 or negative 422); another user's tracker 404
  on every route, another user's category and transaction 404; **figures** equal a hand sum for mixed currencies;
  splits: auto-add counts only matching parts, hand-picked counts whole, both counts once; subcategory counted
  through its parent; range edges (00:00Z on the start day in, 23:59:59.999Z on the end day in, next day out),
  open-ended; planned out until confirmed, excluded-from-stats out, trashed out and back on restore; transfer leg
  422; remove an auto match → stays out after a new matching edit, add again → back; `GET /transactions?trackerId=`
  returns exactly the members and `count` equals its length; category delete with `replaceWith` keeps the figures,
  with `none` drops the rule; delete tracker keeps transactions; `vi.setSystemTime` not needed (no "today" on the
  server). `api.test.ts` backup round-trip; `demo.test.ts` `rowCounts`: none left after account deletion;
  `sample-data.test.ts`: three trackers, one over 100%.
- **Steps 6 to 8** `apps/web/test/tracker-status.test.ts` (local dates: last day, 1 day left, starts tomorrow, ended,
  no dates); `apps/web/test/trackers-panel.test.tsx` (over: "114%", "Over limit", "−" Left; hidden: no percent, no
  word; `rateMissing` "—"). `apps/web/e2e/trackers.spec.ts`: create an auto-add tracker, its count and Used % match
  the transactions; push it over → the three texts, not only colour; hand-pick from `/transactions` with "Add to
  tracker", the chip and list show them, "Remove from tracker" survives reload; filters; **DS1**: a 120-character
  name truncates with its `title` while its badges stay whole, "Eating out" with both badges is whole at 375 and
  1280; sidebar and bottom bar; light and dark, axe (add `/trackers` to `a11y.spec.ts`).

No outside dependency is added, so there are no refused, failed or hang cases. Before each PR, besides `pnpm check`:
PR 1 `pnpm e2e:web import-export.spec.ts delete-account.spec.ts sample-data.spec.ts`; PR 2 `pnpm e2e:web
trackers.spec.ts a11y.spec.ts bulk.spec.ts sidebar.spec.ts shell.spec.ts settings-categories-trash.spec.ts` and
`pnpm e2e:web:burn-in trackers.spec.ts`.

## Out of scope

Tracker lines, income limit kinds, tag rules, smart scan and suggestions, duplicate, logos, sharing, the archive
prompt, a Dashboard widget, a detail page with statistics, MCP tools, trackers in CSV (all PARITY rows, step 9).

## Decisions taken in this plan

- **Link writes skip `LedgerDO`.** Trackers store no transaction money; groups and budget lines write D1 directly
  (ADR-0001 covers ledger writes).
- **Hand-picked members live in the transactions list** (`/transactions?trackerId=`, as groups), not a new detail page.
- **Risk: category re-pointing on delete.** PARITY section 6 says new areas add their own re-pointing; step 3 does it
  in the delete's batch, and the API test guards it. Any later area holding categories (lines, automations) must do
  the same.

## Open decisions

1. **Page path** (`door: two-way`, `confidence: high`, `touches: web routes, nav`). `/trackers` (Planning siblings
   are `/budget`, `/goals`, `/recurring`) or upstream's `/planned/trackers` as E4 names. Recommendation: `/trackers`;
   moving all Planning pages under `/planned/` is a separate change with redirects.
2. **Auto-add computed live, not synced links** (`door: one-way`, `confidence: high`, `touches: D1 schema`). Upstream
   stores rule links and syncs them on visit and by cron, with a cleanup switch. Recommendation: live membership plus
   stored hand-picks and exclusions, as above: no cron, no drift, cleanup always on.
3. **Splits** (`door: two-way`, `confidence: low`, `touches: money calculation`). Upstream counts a split
   transaction whole when any part matches. Recommendation: matching parts only for auto-add (as statistics and
   budgets), whole for hand-picked.
4. **Subcategories** (`door: two-way`, `confidence: low`, `touches: money calculation`). Upstream matches a
   subcategory only when listed. Recommendation: descendants count, as budget lines, so a parent tracks its children.
5. **Limit currency on a base currency change** (`door: one-way`, `confidence: low`, `touches: D1 schema, money`).
   Store the limit's currency and convert at the latest rate (above), or keep limits in the base currency and add
   them to the `base_currency_locked_by_budget` count and `clearBudgetAmounts` in `LedgerDO`. Recommendation: store
   the currency; nothing is lost and the base currency change stays untouched.
6. **Hand-picked income** (`door: two-way`, `confidence: low`, `touches: money calculation`). Uncategorized income is
   not a refund in statistics (PARITY section 11). Recommendation: a hand-picked income lowers spent whatever its
   category (upstream; the user chose it, e.g. a friend paying back a trip).
