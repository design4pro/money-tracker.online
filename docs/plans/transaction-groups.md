# Transaction groups (demo parity D4)

Branch `feat/transaction-groups` from `origin/develop`, PR into `develop`. Opus: a D1 migration and the ledger's
delete paths. Two PRs: **PR 1** API, migration and ledger (steps 1 to 5); **PR 2** UI (steps 6 to 8), from
`feat/transaction-groups-ui` cut from `origin/develop` after PR 1 merges. Remote D1 migration is the user's action.

## Goal

The user puts transactions that belong together (a trip, a renovation) into a named group with an optional note, and
sees every group on `/transaction-groups` with its count, date range and net in the base currency. Opening a group
shows its transactions in the usual list with the usual totals. A group changes no amount, balance or statistic;
deleting it never deletes its transactions.

Upstream (`legacy/moneymatter`, `services/transaction-groups/*`, `pages/transaction-groups/*`, e2e
`transaction-groups.spec.ts`) is the behaviour spec only; the code is new. `routes/groups.ts` starts with
`// Behaviour follows MoneyMatter's transaction groups (AGPL-3.0, see NOTICE.md).`

## Rules (from upstream, unless marked)

- A group has a name (trimmed, 1 to 100) and a note (up to 500, nullable). A transaction is in **at most one** group.
- Members: the user's own transactions that are not in the trash; planned ones may join. Adding or removing one leg
  of a transfer adds or removes both legs.
- Creating needs at least 2 transactions after the legs are added; a group holds at most 500. A request carries at
  most 100 ids (ours: the bulk limit).
- Adding a transaction already in this group is a no-op; one in another group is refused with the groups' names.
- Removing members that would leave fewer than 2 live members is refused (409) unless `force`, which deletes the group.
- Trash keeps membership: a trashed member is left out of count, dates and net, and is back on restore. A permanent
  delete (trash delete, purge, transfer delete, account delete) drops the membership and then deletes every group of
  the user left with fewer than 2 members.
- **Net** (ours): the List summary (`summarizeList`) of the group's live members, so planned and excluded rows count
  and a transfer counts once in `transfers`, never in net. It equals the totals line of `/transactions?groupId=`.

## Steps (one commit each)

1. **Schema and migration.** `packages/db/src/schema/transaction-groups.ts` (export from `schema/index.ts`):
   `transaction_groups` (`id()`, `user_id`, `name`, `note`, `createdAt()`, `updatedAt()`, index on `user_id`) and
   `transaction_group_items` (`transaction_id` **primary key**, FK `transactions.id` cascade; `group_id` FK
   `transaction_groups.id` cascade; index on `group_id`). The primary key on `transaction_id` is the "one group" rule.
   `pnpm -F @mt/db generate` makes migration 0017. `GLOSSARY.md`: **Transaction group** (rules above in plain words).
2. **Dissolve on permanent delete.** `packages/ledger/src/groups.ts`: `dissolveUndersizedGroups(db, userId)`, one
   statement deleting the user's groups with fewer than 2 items. Append it to the batch of `deleteTrashedTransactions`,
   `purgeTrash` (`bulk.ts`), `deleteTrashedTransfer` (`transfers.ts`) and `deleteAccountAndRules`
   (`apps/api/src/lib/recurring.ts`). All already run in `LedgerDO`.
3. **Shared types and list filter.** `@mt/shared`: `TransactionGroupDto` `{ id, name, note, createdAt, dateFrom,
   dateTo, summary: ListSummary }`; `TransactionDto.groupId: string | null`; `groupId` in `TransactionFilters`,
   `transactionQuery` and `transactionSummaryQuery`. `routes/transactions.ts`: `groupId` in `listQuery` (`listFilter`
   adds `id IN (SELECT transaction_id FROM transaction_group_items WHERE group_id = ?)`) and `groupId` per list row.
4. **Routes.** `apps/api/src/routes/groups.ts`, registered in `app.ts`; every query scoped by `user_id`, ids passed
   with `json_each` (bound-parameter limit). Writes are plain D1 batches with an `abortUnless` guard first, not
   `LedgerDO` tasks (see Decisions); the Worker picks the group id so one batch writes the group and its items.
   - `GET /transaction-groups`: all groups, newest `dateTo` first (no live member: `createdAt`).
   - `GET /transaction-groups/:id`: one group; 404 `NotFoundError` for another user's.
   - `POST /transaction-groups` `{ name, note?, transactionIds }` → 201.
   - `PATCH /transaction-groups/:id` `{ name?, note? }`; `DELETE /transaction-groups/:id` → 204.
   - `POST /transaction-groups/:id/add` `{ transactionIds }`; `POST /transaction-groups/:id/remove`
     `{ transactionIds, force? }` → the group, or `{ dissolved: true }`.
   - Refusals: 422 `transactions_not_found` (not the user's, trashed or unknown), 422 `group_too_small`, 422
     `group_too_large` `{ maxSize, count }`, 409 `already_in_group` `{ groups: [{ id, name }] }` (also when a racing
     insert hits the primary key), 422 `not_in_group`, 409 `group_would_dissolve` `{ remaining }`.
5. **Backup and account deletion.** `lib/user-data.ts`: export `transactionGroups` (by `user_id`) and
   `transactionGroupItems` (through the group ids); `deleteUserData` deletes `transaction_groups` by `user_id`
   (items cascade). `lib/restore.ts`: both tables in `TABLES` after `transactions`; older files without the keys
   restore as before. Backup version stays 1.
6. **Groups page.** `server/api.ts` `listTransactionGroupsFn`, `getTransactionGroupFn`. `routes/_app/transaction-groups.tsx`:
   search (name or note), sort select (newest, oldest, name A-Z and Z-A, net high and low; pure helpers in
   `lib/transaction-groups.ts`), shadcn Table with Name (note below), Transactions, Dates, Net (`Money`), row actions
   Open, Edit, Delete; a list layout at 375. Edit is a `FormDialog` (name, note); Delete is a `ConfirmDialog`: "Delete
   group "{name}"? Its transactions stay." Empty state: "No groups yet. Select transactions in the list and choose
   Add to group." Error state: `PageDataError`. Open goes to `/transactions?groupId=`.
7. **Transactions list.** `?groupId=` filter with an `ActiveFilters` chip "Group: {name}"; a group `Badge` on member
   rows linking to the filter (names truncate after badges, DS1). `BulkActions`: "Add to group" opens a dialog with
   "New group" (name, note) or an existing group (Select); while the list is filtered by a group, "Remove from group",
   and on 409 `group_would_dissolve` a confirm "This leaves fewer than 2 transactions, so the group will be deleted.
   Its transactions stay." that resends with `force`. Refusals show their message in `FormError`.
8. **Navigation and docs.** `lib/navigation.ts`: `TRANSACTIONS_LINKS` (Transactions, Groups) as a `SectionNav` on both
   pages; the sidebar, rail and bottom bar keep one Transactions item that is current on `/transaction-groups` too;
   "Groups" in the command palette. PARITY section 4 row "Transaction groups" Done (with the files), Summary row
   "Templates, automations, transaction groups" In progress, a new P2/S row "Group rows collapsed in the transaction
   list and the Latest transactions widget; groups in sample data". Demo parity: D4 "**Done.**", inventory row
   "Transaction groups" present.

## Tests (red first)

- **Step 1** `packages/db/test/schema.test.ts`: the migration applies, a second item for one transaction fails, and
  deleting a transaction or a group removes its items.
- **Step 2** `packages/ledger/test/ledger.test.ts`: purge, trash delete, transfer delete and account delete each
  dissolve a group left with 1 member and keep one left with 2 (a trashed member counts); other users' groups untouched.
- **Steps 3 to 5** `apps/api/test/transaction-groups.test.ts` (workers pool, the main seam): create with mixed
  currencies, net equals `GET /transactions/summary?groupId=` and is a decimal string (USD 10.10 + EUR 5.05 case, no
  float); planned counts, trashed does not and returns on restore; one transfer leg adds both and counts once in
  `transfers`; every refusal code above; add is idempotent; remove under 2 → 409, with `force` → group gone, its
  transactions still listed; DELETE keeps every transaction and balance unchanged; another user's group is 404 and
  their ids are `transactions_not_found`; list order. `api.test.ts` backup: a group round-trips through export and
  restore; `demo.test.ts` `rowCounts` sees no group rows after account deletion (seed one group there).
- **Step 6** `apps/web/test/transaction-groups.test.ts`: search and every sort order, net sort on decimal strings.
- **Steps 6 to 8** `apps/web/e2e/transaction-groups.spec.ts`: select two rows, create a group, the page shows it with
  count and net; open it, the list's totals equal the net; rename; add a row; remove to dissolve with the confirm;
  delete from the page and the transactions remain; adding a grouped row shows the group's name; empty and error
  states; 375 and 1280, light and dark, axe. `navigation.test.ts`: Transactions is current on `/transaction-groups`.

Before each PR, besides `pnpm check`: PR 1 none (API tests run in `pnpm test`); PR 2 `pnpm e2e:web
transaction-groups.spec.ts bulk.spec.ts sidebar.spec.ts` and `pnpm e2e:web:burn-in transaction-groups.spec.ts`.

## Out of scope

Collapsing a group into one row in the transaction list and the Latest transactions widget, a detail dialog, groups
in sample data and the demo, MCP tools, groups in CSV.

## Decisions accepted automatically

- **Do group writes go through `LedgerDO`?** No. Why: they change no amount, balance or `refAmount`; ADR-0001 covers
  ledger writes, and tags CRUD already writes D1 directly. Atomicity comes from one batch with an `abortUnless` guard
  and the primary key; the dissolve on permanent delete does run in `LedgerDO`, inside the delete paths.
- **Net definition?** The List summary of live members. Why: one existing big.js function, and it equals the totals
  line of the group's list; upstream's income minus expense over legs gives the same figure.
- **Group detail?** `/transactions?groupId=` instead of upstream's dialog. Why: reuses the list, filters, totals and
  bulk actions.
- **Endpoints for members?** `POST .../add` and `.../remove` instead of upstream's `DELETE` with a body. Why: matches
  the repo's `bulk-*` POST style.
- **No base-currency lock on group writes** (upstream has one). Why: groups store no money.
- **Navigation:** a section nav, no sidebar children. Why: avoids generalising the Planning-only sidebar section; the
  Nav growth rule allows it with 2 real pages.
- **Request size:** 100 ids per request, 500 per group. Why: the existing bulk limit; upstream's group cap.
