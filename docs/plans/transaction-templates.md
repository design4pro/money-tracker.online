# Transaction templates (demo parity D5)

Branch `feat/transaction-templates` from `origin/develop`, PR into `develop`. Opus: a D1 migration next to the
category and account delete paths. Two PRs: **PR 1** API and migration (steps 1 to 4); **PR 2** UI (steps 5 to 7),
from `feat/transaction-templates-ui` cut from `origin/develop` after PR 1 merges. Remote D1 migration is the user's
action.

**Status: done.** PR 1 (API) and PR 2 (UI) are built; the remote D1 migration is the user's action.

## Goal

In the New transaction dialog the user picks a saved template and the form fills with its account, type, amount,
category, payee, note and tags; they change what differs (the date, the amount) and add the transaction as usual. They
save the current form as a new template, or update the applied one, from the same dialog, and rename or delete
templates on `/settings/templates`. A template is a copy of field values: nothing links it to the transactions made
from it, so editing or deleting it never changes a past transaction.

Upstream (`legacy/moneymatter`: backend `services/transaction-templates/*`, frontend
`components/dialogs/manage-transaction/components/templates/*`, e2e `transactions/transaction-templates.spec.ts`) is
the behaviour spec only; the code is new. `routes/transaction-templates.ts` starts with
`// Behaviour follows MoneyMatter's transaction templates (AGPL-3.0, see NOTICE.md).`

## Rules (from upstream, unless marked)

- Fields: `name` (trimmed, 1 to 100, unique per user), `type` (`income` or `expense`), and the optional `accountId`,
  `amount`, `categoryId`, `payeeId`, `note` (up to 2048, ours: the form's limit), `tagIds` (up to 20, ours: the
  transaction limit). No date, planned or excluded flag. Upstream's `paymentType` and `originalCurrencyCode` are left
  out: our form has neither.
- `amount` is a TEXT decimal in the template's account currency, compared and normalized with big.js
  (`normalizeMoney`), greater than zero (ours: the rule `positiveAmount` applies to a transaction). An amount needs an
  account (422 `amount_requires_account`); null means the user types it each time.
- Every reference must be the user's own (404 `NotFoundError`, as `assertOwnCategory`/`assertOwnPayee`/`assertOwnTags`
  answer); an archived account is refused (422 `account_archived`). Update validates the merged row, so a partial
  update cannot leave an amount without an account.
- Deleting a category re-points its templates in the same batch as its transactions: to `replaceWith`, or null for
  `replaceWith=none` or no replacement (PARITY section 6). Deleting a payee or a tag drops it from templates (FK
  `set null`, tag link cascade). Deleting an account clears the template's account **and** amount together.
- Applying a template fills only what the form offers: an archived category, a missing payee or tag is left empty; a
  template whose account is not offered keeps the form's account and leaves the amount empty (the amount belongs to
  the other currency). Ours: the form is replaced as a whole, the date stays today.

## Steps (one commit each)

1. **Schema and migration.** `packages/db/src/schema/transaction-templates.ts` (export from `schema/index.ts`):
   `transaction_templates` (`id()`, `user_id`, `name`, `type`, `account_id` FK accounts `set null`, `amount`
   `money()` nullable, `category_id` FK categories `set null`, `payee_id` FK payees `set null`, `note`, `createdAt()`,
   `updatedAt()`; unique index `(user_id, name)`, index on `user_id`) and `transaction_template_tags` (`template_id`
   FK cascade, `tag_id` FK tags cascade, primary key on both, index on `tag_id`). No column anywhere points from a
   transaction to a template. `pnpm -F @mt/db generate` makes migration 0019. `GLOSSARY.md`, Transactions section:
   **Transaction template** (saved field values that fill the New transaction form; not linked to any transaction).
2. **Shared type.** `@mt/shared`: `TransactionTemplateDto` `{ id, name, type, accountId, amount: string | null,
   categoryId, payeeId, note, tagIds: string[], createdAt, updatedAt }`. The body zod lives in the route, next to
   `moneyString` (which needs `@mt/db`).
3. **Routes.** `apps/api/src/routes/transaction-templates.ts`, registered in `app.ts`; every query scoped by
   `user_id`; plain D1 batches like `tags.ts` (no `LedgerDO`, see Decisions). `lib/ownership.ts` gains
   `assertOwnAccount` (returns the status).
   - `GET /transaction-templates`: all, by name A to Z, with `tagIds` (one query on the link table, ids through
     `json_each`). An amount whose account is null is returned as null.
   - `POST /transaction-templates` → 201; `PATCH /transaction-templates/:id` (partial; `null` clears, `tagIds`
     replaces the set; empty body 422) → the template; `DELETE /transaction-templates/:id` → 204. Unknown or another
     user's id → 404. Name collision → 409 `template_name_taken` (a template keeps its own name on rename).
4. **Delete paths and backup.** `routes/categories.ts` delete batch: `UPDATE transaction_templates SET category_id = ?
   WHERE user_id = ? AND category_id = ?` before the category goes. `deleteAccountAndRules` (`lib/recurring.ts`): set
   `account_id` and `amount` to null for the account's templates in its batch. `lib/user-data.ts`: export
   `transactionTemplates` and `transactionTemplateTags`, delete templates by `user_id` (links cascade).
   `lib/restore.ts`: both tables in `TABLES` after accounts, categories, payees and tags; older files restore as
   before; backup version stays 1. PARITY section 4 "Transaction templates" Done (with the files).
5. **Form values.** `apps/web/src/lib/transaction-templates.ts`: pure `readTransactionForm(formData)` (also used by
   `handleSubmit`), `templateToFormValues(template, choices)` (the dropping rules above) and
   `formToTemplateBody(values)`. `TransactionForm` gains `initial?: TransactionFormValues` (create mode) and
   `formRef` (the dialog reads the current values from the form element for "Save as template…" and "Update"); the dialog remounts it with a new `key` when a template is applied.
6. **Dialog.** `server/api.ts` `listTransactionTemplatesFn`, loaded in the `_app` shell loader with tags and payees,
   passed into `NewTransactionProvider`. Above the form a "Templates" `DropdownMenu`: one item per template (applies
   it), then "Save as template…" and, once one is applied, "Update "{name}"". Save opens a nested `FormDialog` (Name,
   button "Save template"; 409 shows "A template with this name already exists." in `FormError`). After apply the
   trigger shows the template's name, focus moves to the amount and a `role="status"` line reads "Template "{name}"
   applied." Empty menu: "No templates yet. Fill the form and choose Save as template." Strings in `en` only.
7. **Settings page.** `routes/_app/settings/templates.tsx` and `components/templates-panel.tsx` after
   `tags-panel.tsx`: a table of name, account, amount (`Money`), category; Rename (`FormDialog`) and Delete
   (`ConfirmDialog`: "Delete template "{name}"? Transactions made from it stay as they are."); a list layout at 375.
   `SETTINGS_LINKS` gains "Templates" after Payees. Demo parity: D5 "**Done.**".

## Tests (red first)

- **Step 1** `packages/db/test/schema.test.ts`: migration 0019 applies; a second template with the same name for one
  user fails, for another user passes; deleting a tag removes its link; deleting a payee nulls `payee_id`.
- **Steps 2 to 4** `apps/api/test/transaction-templates.test.ts` (workers pool, the main seam): empty list; create and
  read back every field; amount comes back as a decimal string ("10.10" normalizes to "10.1",
  "0.300000000000000001" (18 fraction digits, the most `normalizeMoney` accepts) keeps every digit and one with 19 is 422), zero, negative, non-decimal and an amount without an account are 422; every foreign or unknown reference is 404;
  archived account 422; partial update keeps untouched fields, `tagIds: []` clears tags, clearing the account while an
  amount is set is 422; name collision 409 on create and rename, own name accepted; another user's template is 404 on
  read, update and delete and absent from their list. **Past transactions:** create a transaction with the template's
  values, then update and delete the template; the transaction's fields, balance and `refAmount` are unchanged.
  Category delete with `replaceWith` re-points the template, with `none` and with no transactions nulls it; account
  delete clears account and amount. `api.test.ts`: a template with tags round-trips through export and restore;
  `demo.test.ts` `rowCounts`: seed a template, no template rows after account deletion.
- **Step 5** `apps/web/test/transaction-templates.test.ts`: `templateToFormValues` drops an archived category, a
  missing payee or tag, and the amount when the account is not offered; `formToTemplateBody` keeps the amount string
  as typed (trimmed) and sends null for empty fields.
- **Step 6** `apps/web/test/new-transaction-templates.test.tsx`: picking a template fills every field and announces
  it; Save as template sends the current fields; Update sends a `PATCH` to the applied id; a 409 shows the message.
- **Steps 6 and 7** `apps/web/e2e/transaction-templates.spec.ts` (the upstream journey): fill the form, save as
  template "Coffee run"; reopen, the form is empty; apply it, every field is filled; add the transaction; rename and
  delete the template in settings, the transaction in the list keeps its amount, category and note; empty menu text;
  375 and 1280, light and dark, axe. `navigation.test.ts`: Templates in `SETTINGS_LINKS`.

No outside dependency: every wait is on our own API, so there are no refused, failed and hang cases to add.

Before each PR, besides `pnpm check`: PR 1 none (API tests run in `pnpm test`); PR 2 `pnpm e2e:web
transaction-templates.spec.ts shell.spec.ts ledger.spec.ts settings-nav.spec.ts a11y.spec.ts` and `pnpm
e2e:web:burn-in transaction-templates.spec.ts`.

## Out of scope

Templates for transfers and splits, a keyboard shortcut, "stale template" warnings, templates in sample data, the
demo and CSV, MCP tools, payment type and original currency fields.

## Open decisions

- **Amount precision** (`door: two-way`, `confidence: low`, `touches: money`): round a template amount to its account
  currency's decimals half-up (upstream) or store it normalized as typed? Recommended: store it as typed, normalized,
  because `POST /transactions` accepts the same string and rounding here would make a template disagree with a
  transaction typed by hand. Revisit when transactions get currency-decimal rounding. **User's answer: "Store as typed
  (Recommended)"**: normalize with big.js, do not round to the account currency's decimals.

## Decisions accepted automatically

- **Do template writes go through `LedgerDO`?** No. Why: a template moves no balance and no transaction refers to it;
  ADR-0001 covers ledger writes, and tags and groups already write D1 directly. Creating the transaction from a filled
  form still goes through `POST /transactions` and `LedgerDO`.
- **Name uniqueness:** exact `(user_id, name)` after trimming, like tags. Why: SQLite `lower()` is ASCII only, and
  tags set the precedent; upstream compares case-insensitively.
- **List order:** by name, not upstream's creation order. Why: the list is a picker.
- **Loading:** in the shell loader with tags and payees, not lazily on open. Why: the dialog already gets its choices
  there, and it avoids a loading and error state inside the menu.
- **Apply replaces the whole form**, with no confirm. Why: our create form has no splits or refunds to lose.
- **Management on `/settings/templates`** (rename, delete); field changes go through "Update" in the dialog. Why:
  reuses the form instead of a second template editor.
