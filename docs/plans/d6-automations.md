# Automations (demo parity D6)

Branch `feat/d6-automations` from `origin/develop`, PRs into `develop`. Opus: a D1 migration and a change to the
`LedgerDO` write path. **PR 1** migration, engine, hook and API (steps 1 to 5); **PR 2** UI (steps 6 to 8), from
`feat/d6-automations-ui` cut from `origin/develop` after PR 1 merges. The remote D1 migration is the user's action.

**Status: built (PR 1 steps 1 to 5, merged; PR 2 UI steps 6 to 8 in review).** User decisions: 1 as recommended (CSV import always, `POST /transactions` only with `applyAutomations: true`, which the form does not send); 2 as recommended (one table, JSON bodies, kept consistent by the delete paths).

## Goal

On `/transactions/automations` the user keeps an ordered list of automations: when a new transaction matches the
conditions, set its category, payee or note, add tags, or exclude it from statistics. The first enabled automation
that changes something wins, inside the `LedgerDO` task that saves the row. The user creates, edits, enables,
reorders and deletes automations, sees how often each fired, and sees one paused because something it names was
deleted.

Upstream (`legacy/moneymatter`: backend `services/transaction-automations/*`, shared
`types/transaction-automations.ts`, frontend `pages/automations/**`) is the behaviour spec only; the code is new. New
files start with `// Behaviour follows MoneyMatter's transaction automations (AGPL-3.0, see NOTICE.md).`

## Rules (from upstream, unless marked "ours")

- **Automation:** `name` (trimmed, 1 to 120), `isEnabled`, `position` (new ones go last; a delete leaves a gap),
  `conditions` `{ match: 'all' | 'any', items }` (1 to 10), `actions` (1 to 5, each type once), `matchCount`,
  `lastMatchedAt`, `pausedReason`. At most 100 per user.
- **Conditions.** Text is matched case-insensitively on trimmed keywords; a missing note reads as "".
  - `note`: `contains_any`, `not_contains_any`, `starts_with_any`, `ends_with_any`, `equals_any` (1 to 20 keywords of
    1 to 64), or `is_empty` (no keywords; true only for a blank note).
  - `payee`, `account`: `in` / `not_in` 1 to 20 ids. No payee is outside `in` and inside `not_in`. Ours: an import row
    whose payee the import creates has no payee.
  - `amount` against the unsigned amount: `gte` (min), `lte` (max), `between` (both, min ≤ max, inclusive), `equals`
    (min). Ours: bounds are TEXT decimals compared with big.js. Currency `transaction` (the amount), `base`
    (`refAmount`), or a `specific` code (false unless the account is in it).
  - `transactionType` `equals` income or expense, once per automation. `dayOfMonth` `between` 1 to 31, inclusive, UTC.
  - `all` stops at the first false item, `any` at the first true one.
  - Ours, left out: `merchant` (no bank data), `accountGroup`, `bankConnection`.
- **Actions.** `set_category` is skipped when the row has a category. `set_payee` replaces. `add_tags` adds and counts
  as applied even when all are present; ours: skipped past 20 tags. `set_note` `replace` / `append` / `prepend` (value
  1 to 200, one space between, trimmed, cut at 2048, ours). `exclude_from_stats` is skipped on an excluded row.
- **First match wins.** Enabled automations run by `position`, then `id`. The first that matches and applies an
  action stops the run; one whose every action was skipped falls through. A match naming a category, tag, payee or
  account that no longer exists is paused and skipped. A firing adds 1 to `matchCount` and sets `lastMatchedAt`.
- **Which rows** (see "Needs user decision" 1): new, real, non-transfer rows whose write asks for it. Never planned
  rows, transfer legs, confirming, recurring records or matches, restore, sample data, the demo seed, or edits.
- **References.** Create and update: every id must be the user's, else 422 `stale_reference` with `path`
  (`conditions.items[2]`, `actions[0]`). Deleting a category with a replacement repoints to it; any other category,
  tag, payee or account delete pauses each automation naming it (`isEnabled` false, `pausedReason`
  `{ kind: 'missing_reference', refType, refId, label, at }`) in the delete's batch. An update sending conditions or
  actions, or enabling, re-checks and clears `pausedReason`; enabling a broken one is 422.
- **Reorder** takes the user's full id set; any other set is 409 `reorder_stale`.

## Steps (one commit each)

1. **Shared contract.** `packages/shared/src/automations.ts`: types, `AUTOMATION_LIMITS`, zod schemas for conditions,
   actions and the create, update and reorder bodies, `TransactionAutomationDto`. An amount bound is a non-negative
   decimal string in the form `moneyString` accepts, checked with big.js (shared cannot import `@mt/db`).
   `GLOSSARY.md`, Transactions: **Automation** (_Avoid_: rule).
2. **Schema.** `packages/db/src/schema/transaction-automations.ts`: `transaction_automations` (`id()`, `user_id`,
   `name`, `is_enabled`, `position` `CHECK >= 0`, `conditions` and `actions` JSON text, `match_count`,
   `last_matched_at`, `paused_reason` JSON text, timestamps; index `(user_id, position)`, no unique position).
   `pnpm -F @mt/db generate` makes migration 0020.
3. **Engine.** `packages/ledger/src/automations.ts`: pure `runAutomations(row, automations, exists)` returning the
   changed row, the automation that fired and the ones to pause. No IO.
4. **`LedgerDO` hook.** `createTransaction` and `importTransactions` take `applyAutomations`. In the same task, after
   ownership checks and pricing (so `base` sees the current base currency): read the enabled automations (a stored
   body failing the schema is logged and skipped) and which referenced ids exist, run the engine per row, write
   through the existing ledger functions, then one batch pauses and bumps `match_count`. `createBody` in
   `routes/transactions.ts` gains `applyAutomations` (default false); `routes/import-export.ts` passes true.
5. **Routes and delete paths.** `apps/api/src/routes/transaction-automations.ts` in `app.ts`, scoped by `user_id`,
   plain D1 like `transaction-templates.ts`: `GET` (by position, id), `POST` → 201 (101st: 422 `automation_limit`),
   `PATCH /:id` (partial; empty 422), `DELETE /:id` → 204, `PUT /transaction-automations/reorder` → the list; another
   user's id 404. Repoint or pause in `routes/categories.ts`, `tags.ts`, `payees.ts` and `deleteAccountAndRules`.
   `lib/user-data.ts` exports and deletes them; `lib/restore.ts` `TABLES` after accounts, categories, payees and tags.
   PARITY section 4 "Automations" In progress.
6. **Form model.** `apps/web/src/lib/transaction-automations.ts`: pure `automationToForm`, `formToBody` (bounds stay
   strings), row errors from the shared schema, `describeAutomation` ("Note contains "fuel" → Category: Car");
   `server/api.ts` functions.
7. **Page.** `routes/_app/transactions_.automations.tsx` (not nested); `TRANSACTIONS_LINKS` gains "Automations", with
   one current page (`isPathActive`, `sectionOnly`). `components/automations-panel.tsx`: rows in order with name,
   `describeAutomation`, "Matched N times", last match (`formatDate`), enable `Switch`, "Move up" / "Move down" (no
   drag and drop, as C6), Edit, Delete (`ConfirmDialog`: "Delete automation "{name}"? Transactions it already changed
   stay as they are."). Paused: badge "Paused" and "Its category was deleted. Edit it to pick another." Empty: "No
   automations yet. Create one to categorize imported transactions." Errors: `PageDataError`. List layout at 375.
8. **Editor.** `components/automation-dialog.tsx` (`FormDialog`): Name, "Match all / any", condition rows (field,
   operator, keywords, payee or account multi-select, amount with currency, day range), action rows, "Add condition",
   "Add action"; a 422 `stale_reference` marks the row at `path`. Strings in `en`. PARITY row Done; D6 "**Done.**"

## Tests (red first; each port names its upstream case)

- **1** `packages/shared/test/automations.test.ts`: `zod-schemas.unit.ts` cases; bounds agree with `moneyString` on
  18/19 fraction digits, negative and non-decimal. **2** `packages/db/test/schema.test.ts`: 0020 applies, negative
  position fails.
- **3** `packages/ledger/test/automations.test.ts` (main seam, pure): `evaluate-conditions.unit.ts` (operator table,
  `is_empty`, null payee, unsigned and 3-decimal amounts, `base`, `specific`, type, account, UTC day, short-circuit),
  `apply-actions.unit.ts` (note modes, cut), and from `hook.e2e.ts`: fall-through, highest match wins and the other
  after reorder, present tag counts, kept category still gets tags, excluded row falls through, missing reference
  pauses and the next fires.
- **4, 5** `apps/api/test/transaction-automations.test.ts` (HTTP seam): `applyAutomations` changes the row, without it
  nothing; planned, transfer, confirm and occurrence rows untouched; CSV import changes matches, keeps a mapped
  category, adds tags, counts firings; another user's automation never applies; balances and `refAmount` unchanged;
  `base` during a running base currency change. `crud.e2e.ts`: defaults and order, patch, delete, reorder 409, caps,
  foreign id 422 with `path`, 404; reference lifecycle (pause, repoint, rename keeps paused, enable refused, fix
  clears); backup round-trip; account deletion removes them (`demo.test.ts`).
- **6 to 8** `apps/web/test/transaction-automations.test.ts`: `automation-validation.test.ts` errors, `editor.test.ts`
  (edit round-trips unchanged, invalid form never calls the API); `navigation.test.ts`. E2E
  `apps/web/e2e/transaction-automations.spec.ts`: create, a CSV import applies it, reorder changes the winner, a
  category delete shows the badge, empty and error states; 375 and 1280, light and dark, axe.
- **Outside dependencies:** none; D1 and `LedgerDO` are ours.

Before PR 2, besides `pnpm check`: `pnpm e2e:web transaction-automations.spec.ts sidebar.spec.ts` and
`pnpm e2e:web:burn-in transaction-automations.spec.ts`. PR 1: nothing more.

## Out of scope

Preview and apply to past transactions (upstream `/preview`, `/:id/apply`; new PARITY row P2/S), running on edits,
`merchant` / account group / bank connection conditions, MCP, sample data and demo, drag and drop, analytics events.

## Decisions accepted automatically

- **Engine:** pure, in `@mt/ledger`, applied before the insert. Why: one atomic write; upstream updates after insert.
- **CRUD outside `LedgerDO`.** Why: no amount or balance; D4 and D5 write D1 directly.
- **`matchCount` in a batch after the insert, same task.** Why: upstream bumps it out of band; it never moves money.
- **`set_category` fills only an empty category, on every row.** Why: upstream keeps a mapped CSV category.
- **Bounds as TEXT decimals, big.js.** Why: ADR-0002.
- **No base-currency lock** (upstream has one). Why: `LedgerDO` serializes the run with revaluation.
- **API `/transaction-automations`, page `/transactions/automations`.** Why: like `/transaction-templates`; the page
  path is the parity row's.
- **Limits as upstream.** **Preview and apply to history left out.** Why: the row asks only for new transactions.

## Needs user decision

1. **Which new transactions do automations run on?** `door: two-way`, `confidence: low`, `touches: ledger`. Upstream:
   imported and bank-synced rows, plus API rows sent with `applyAutomations: true`; never form rows, so an automation
   never overrides what the user just chose. Recommendation: CSV import always; `POST /transactions` only with the
   flag, which the form does not send. Alternative: every real form row too (fires far more, as we have no bank sync).
   Either answer only changes which callers pass the flag.
2. **One table with JSON `conditions` and `actions`, kept consistent by the delete paths instead of foreign keys?**
   `door: one-way`, `confidence: high`, `touches: schema`. Recommendation: yes, as upstream; a foreign key cannot point
   at four kinds of rows, and the runtime check pauses what a delete path misses.
