# Budget: line groups, notes and period overview (demo parity E3)

Task E3 of `docs/plans/moneymatter-demo-parity.md`, with the DS1 truncation rule. Owners: designer (steps 6 to 8 first),
implementer. Opus: a D1 migration and money arithmetic. Two PRs into `develop`: **PR 1** API, migration and data
(steps 1 to 5) on `feat/budget-overview`; **PR 2** UI and docs (steps 6 to 9) on `feat/budget-overview-ui`, cut from
`origin/develop` after PR 1 merges. The remote D1 migration is the user's action.

Upstream (`legacy/moneymatter`, `services/budget-plans/{line-groups,set-line-note,set-period-note,period-pace}.ts`,
`fold/line-pace.ts`, frontend `pages/budget/helpers.ts` `spendingPace`/`paceStateOf`/`aggregatePace`, and
`components/panel-{breakdown,pace,note}-section.vue`) is the behaviour spec only; the code is new. Files that port a
formula start with `// Follows MoneyMatter's budget plans (AGPL-3.0, see NOTICE.md).`

## Goal

On `/budget` the user sorts lines into named groups (Bills, Everyday, Life) with a subtotal each, writes a note for the
month and a note per line and month, and sees a **period overview** above the lines: the breakdown
`Carried in + Assigned − Spent = Left` for the month, which adds up to the cent, and the spending pace ("Spent 31% ·
Usually by today 42%", "Day 12 of 31 · 19 days left"). Line names are the last text to truncate: badges never squeeze
them (DS1).

## Rules

- **Breakdown.** Per line, per group, and for the month: `carriedIn + assigned − spent = remaining`, all big.js on TEXT
  decimals in the base currency (spending counted by `refAmount`, as today). Group totals plus ungrouped lines equal the
  month's totals. `unbudgeted` stays outside the breakdown, shown under it as today.
- **Groups.** A group has a name (trimmed, 1 to 200). A line is in at most one group (`budget_lines.group_id`).
  Groups and lines are listed by `createdAt, id`; ungrouped lines come last, under "No group" only when a group
  exists, so a budget without groups looks as it does today. Deleting a group keeps its lines, ungrouped.
- **Notes.** A month note per user and month; a line note per line and month. Trimmed, at most 1000 characters;
  `null` or blank deletes it. Copy previous month copies no notes.
- **Pace** (ported). `funded = max(0, totals.carriedIn) + max(0, totals.assigned)`; `spentShare = max(0, totals.spent) /
  funded`; when funded is 0 it is 100% if anything was spent (upstream) and `null` only when nothing was. Day `d` of `n` counts today (UTC) as elapsed, clamped to the month. For the
  current month only, each funded line's expected share is the **median** over the previous 3 months in which the line
  had net spending above 0 of (spent through day `ceil(d/n × days of that month)` ÷ that month's spending), clamped
  to 0..1, when at least 2 such months exist; otherwise `d/n`. The month's expected share is the funding-weighted mean
  of the lines (`basis: 'history'` if any line used history, labelled "Usually by today"; else `'elapsed'`,
  "Time elapsed"). Past months: `d = n`; future months: `d = 0`. State: `over` when `totals.remaining < 0`, `ahead`
  when `spent% − expected% > 15`, else `ok` (`null` with no share). Percents are rounded half up to one decimal with
  big.js (`percentOf`) before they become numbers.

## Steps (one commit each)

1. **Schema and migration.** `packages/db/src/schema/budgets.ts`: `budget_line_groups` (`id()`, `user_id`, `name`,
   `createdAt()`, index on `user_id`); `budget_lines.group_id` text, FK `budget_line_groups.id` **on delete set
   null**; `budget_month_notes` (`user_id`, `month`, `note`, PK `(user_id, month)`); `budget_line_notes` (`line_id`
   FK cascade, `month`, `note`, PK `(line_id, month)`). `pnpm -F @mt/db generate` makes migration 0018. Check the SQL:
   `group_id` must be a plain `ALTER TABLE budget_lines ADD ... REFERENCES ... ON DELETE set null` (as in 0004),
   never a `__new_budget_lines` rebuild, which would cascade-delete every assignment and line category.
   `GLOSSARY.md`: **Budget line**, **Line group**, **Budget note**, **Spending pace** (rules above in plain words).
2. **Shared types and pure helpers.** `packages/shared/src/budgets.ts`: zod `budgetGroupBody` `{ name }`,
   `budgetNoteBody` `{ note: string | null }` (`BUDGET_NOTE_MAX = 1000`), `groupId` (nullable, optional) in the line
   body schemas, moved here from `routes/budget.ts`. `packages/shared/src/budget-pace.ts` (AGPL note):
   `historyShare`, `budgetPace({ lines, totals, month, today, history })` → `BudgetPaceDto`. `index.ts`:
   `BudgetLineDto` += `groupId`, `note`; `BudgetGroupDto { id, name, totals }`; `BudgetDto` += `groups`, `note`,
   `pace: { day, days, daysLeft, spentPercent, expectedPercent, basis, state }`.
3. **Routes** (`apps/api/src/routes/budget.ts`; every query scoped by `user_id`; plain D1 writes, as lines and
   assignments are today). `POST /budget/groups` → 201; `PATCH /budget/groups/:id`; `DELETE /budget/groups/:id` → 204
   (lines ungrouped); `groupId` on `POST`/`PATCH /budget/lines` (another user's or unknown group → 404);
   `PUT /budget/notes/:month` and `PUT /budget/lines/:id/notes/:month` → `{ month, note }`. `GET /budget` adds groups
   with totals, notes, and `pace`; for the current month it reads spending from 3 months back (`countedTransactions`
   with the earlier start), keyed by line and day.
4. **Backup, deletion, sample data.** `lib/user-data.ts` exports and deletes the three new tables (line notes through
   the line ids); `lib/restore.ts` `TABLES`: `budgetLineGroups` before `budgetLines`, notes after; older files without
   the keys restore as before; backup version stays 1. `lib/sample-data.ts`: groups Everyday (Groceries, Eating out,
   Transport) and Life (Fun, Shopping), one month note.
5. **PR 1 docs.** PARITY section 7: "Line groups, line and period notes" In progress (API done, UI in PR 2).
6. **Period overview** (designer first). `pnpm dlx shadcn@latest add textarea` in `apps/web`. New
   `components/budget-overview.tsx`: one card **above** the lines, never a side panel (the table needs 63rem; DS6).
   Sections in a grid, 1 column, 3 from a 48rem container: Breakdown (four `Money` rows with `+`, `−`, `=`, the result
   body weight, Left in danger when negative), Spending pace (two `Meter`-style bars with percent boxes, the day line,
   the state in words: "Spending ahead of the usual pace", "Overspent"), Note (Textarea, "{n}/1000", Save). Hide
   amounts: breakdown masked through `Money`, pace bars empty and percents hidden as on Goals; the note stays.
7. **Groups in the list.** `budget-view.tsx`: one header row per group (`th scope="rowgroup"`, name, subtotals in the
   same columns; in the list layout a statement row) with `RowActions` Rename and Delete ("Delete group {name}? Its
   lines stay, without a group."); "Add group" in the toolbar (`FormDialog`); a "Group" `NativeSelect` in the line form.
8. **Line badges, notes and DS1.** Each line shows a carry badge ("Carries unspent", "Carries unspent and overspent";
   none for `none`) and a note badge (icon, "Note" text) on its **second line**, before the categories caption: the
   name has line 1 to itself and truncates only when longer than the row (`title` whole); badges never shrink
   (`shrink-0`); the categories caption truncates first. A row action "Note for {Month YYYY}" opens a `FormDialog`
   with the line note. `DESIGN.md` "Tables and lists": the DS1 rule (amounts never truncate; the name is the last text
   to truncate; badges, pills and captions move to the row's second line first) and the Budget line shape.
9. **PR 2 docs.** PARITY section 7: the row Done (files named), new row "Period overview: breakdown and spending pace"
   Done, new Missing rows "Reorder lines and groups" (P2/S) and "Overview: scheduled, assigned vs spent trend, goals;
   pace from recurring payments" (P2/M). Demo parity: E3 **Done**, inventory row "Budget: line groups, period overview
   panel, notes" present.

## Tests (red first)

- **Step 1** `packages/db/test/schema.test.ts`: the migration applies to a database holding lines, categories and
  assignments and keeps every row; deleting a group sets its lines' `group_id` to null; deleting a line drops its notes.
- **Step 2** `packages/shared/test/budget-pace.test.ts`: upstream `helpers.test.ts` `spendingPace` cases (30% of
  1000 with 23 of 30 days; income counts 0; negative carry funds nothing; nothing funded but spent → 100%; not started
  → 0 elapsed; capped at the end) and `historyShare` (median of 3, fewer than 2 months → elapsed, a whole day never
  rounds up); funding-weighted mix of history and elapsed lines; `ahead` at 15.1 points, not at 15.
- **Steps 2 and 3** `apps/api/test/budget-overview.test.ts` (workers pool, the main seam): **the breakdown identity**
  `carriedIn + assigned − spent = remaining` holds exactly per line, per group and for totals, and groups plus
  ungrouped equal totals, with a USD base and EUR and PLN expenses and a refund (amounts like 10.10, 5.05, 0.1 + 0.2;
  string equality, no float); with a `signed` carry deficit; **empty**: no lines (all `"0"`, `spentPercent` null),
  lines with nothing assigned, a month with no transactions. Groups: CRUD, delete ungroups, another user's group 404 on
  every route and as a line's `groupId`. Notes: set, read back in `GET /budget`, 1001 characters → 422, blank deletes,
  another user's line 404, copy month copies none. Pace via `vi.setSystemTime`: day and days in the current, a past
  and a future month. `api.test.ts` backup: groups and notes round-trip; `demo.test.ts` `rowCounts`: none left after
  account deletion; `sample-data.test.ts`: the new rows.
- **Steps 6 to 8** `apps/web/test/budget-overview.test.tsx`: breakdown rows and signs, masked while hidden, state words.
  `apps/web/e2e/budget.spec.ts`: add a group, move a line into it, the subtotal shows; delete the group, the line stays;
  the overview's Left equals the table's total Left; save a month note and a line note (badge appears, survives
  reload); **DS1**: a line "Health & fitness" with a carry badge and a note at 375 and 1280 is not truncated
  (`scrollWidth <= clientWidth`) and its badges sit below it; a 120-character name truncates with its `title` while
  its badges stay whole; light and dark, axe (`budget.spec.ts` runs axe on `/budget`).

No outside dependency is added, so there are no refused, failed or hang cases. Before each PR, besides `pnpm check`:
PR 1 none; PR 2 `pnpm e2e:web budget.spec.ts a11y.spec.ts dashboard-customize.spec.ts` and
`pnpm e2e:web:burn-in budget.spec.ts`.

## Out of scope

Reordering lines and groups (no `sort_order` yet), multiple plans and cadences, pools, line goals, per-line pace hints,
the schedule basis of the pace (recurring payments), the overview's Scheduled, trend and Goals sections, notes in CSV,
MCP tools.

## Decisions taken in this plan

- **Group and note writes skip `LedgerDO`.** They store no money; budget lines and assignments already write D1
  directly (ADR-0001 covers ledger writes).
- **Overview above the lines, not a side panel.** Budget needs 63rem for its table; a panel would push it to the list
  at every desktop width.
- **Pace basis: history, then time elapsed.** Upstream's schedule basis needs recurring occurrences per line; it is a
  PARITY row. Prior months use today's line categories (we keep no category history).

## Open decisions

1. **Line note scope** (`door: two-way`, `confidence: high`, `touches: D1 schema`). Per line **and month** (upstream)
   or one note per line. Recommendation: per month, as above; a later change is an additive migration.
2. **Deleting a group with lines** (`door: two-way`, `confidence: high`, `touches: D1 schema`). Ungroup the lines
   (FK `set null`) or refuse with 409 as upstream. Recommendation: ungroup, as above: no data is lost and the button
   needs no disabled reason (DS8).
3. **Breakdown words** (`door: two-way`, `confidence: low`, `touches: money display`). The page's words with a minus
   (`Carried in + Assigned − Spent = Left`) or upstream's (`Carried over + Assigned + Activity = Available`, activity
   negative). Recommendation: the page's words, as above, so one figure has one name across the table, the overview
   and the Dashboard; the arithmetic is the same.
