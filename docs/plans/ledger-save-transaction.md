# ledger-save-transaction: one atomic, serialized write per transaction save

Branch `fix/ledger-save-transaction` (from `origin/develop`). Ledger decisions: `spikes/ledger-d1/README.md`.

## Goal

Saving a transaction (form, API, CSV import) is one request and one `LedgerDO` call that writes the row, its payee
and its tags in one D1 batch, so a failure leaves nothing behind and a retry cannot duplicate a row. The base-currency
value (`refAmount`) is priced inside the DO queue, so a concurrent `revalue()` can never store it in the old base
currency. Every write to a transaction or to what hangs off it (payee, tags, splits, bulk fields) goes through
`LedgerDO`. Money stays TEXT decimals handled with big.js; no `Number`/float arithmetic anywhere in the new code.

## Design

- **Payee** is the column `transactions.payee_id`, so it rides on the existing row INSERT/UPDATE; no extra statement.
- **Tags** (`transaction_tags`) are extra statements in the same batch as the CAS:
  - create: `INSERT INTO transaction_tags SELECT ?, value FROM json_each(?) WHERE EXISTS (SELECT 1 FROM transactions
    WHERE id = ? AND user_id = ?)` after the row INSERT. The id is fresh, so the row exists only if the CAS won.
  - update: a replace is two statements (DELETE + INSERT), and `changes() = 1` stops meaning "the CAS won" after a
    multi-row DELETE. So the tag statements are guarded by the CAS predicate itself (`casPredicate()` in `cas.ts`:
    `version = ?` for the account plus `alsoRequire` for a move) and placed before the CAS in the batch, where that
    predicate holds exactly when the CAS will fire. `withCas`/`withCasPair` gain `plan.before` and check the CAS
    result at index `before.length`. `casBalances` builds its WHERE from the same helper, so the two can't drift.
- **Pricing** stays in `apps/api` (`computeRefAmount` needs drizzle and rates). It's passed in the way `updateTransfer`
  does: `UpdateTransactionInput.price?: (p: { currencyCode; amount; time }) => Promise<string>`, called once, before
  `withCas`, when `refAmount` is absent and amount, day or currency changes. For create, the DO prices before calling
  `createTransaction` (the `createTransfer` pattern).
- **Ownership** (category, payee, tags) is checked inside `#serial` with helpers in `apps/api/src/lib/ownership.ts`.
  An unknown id throws `NotFoundError`, which maps to 404 across the RPC boundary.
- **Endpoint error bodies stay as they are.** Splits and the PATCH-with-splits check return a result union from the
  DO (`{ ok: false, error: 'transaction_has_splits' }` and so on). The route maps it to today's status and body.
  Throwing would change the body to `{ error: err.name }`.

## Steps (one commit each)

1. **Glossary.** Add root `GLOSSARY.md` with one or two lines each for Ledger, LedgerDO, Transaction, Transfer, Base
   currency, Ref amount, Revalue, Payee, Tag, Split.
2. **Ledger package: labels in the CAS batch.** In `packages/ledger/src/cas.ts`, add `casPredicate`, `before` in
   `CasPlan` and the `withCasPair` statements, and read the result index. In `transactions.ts`, add `payeeId?` and
   `tagIds?` to `CreateTransactionInput`/`UpdateTransactionInput`, `price?` on update, and payee in the INSERT and
   `rewriteRow`. Add a new `labels.ts` with `tagStatements(db, { transactionId, tagIds, guard })` and
   `setTransactionLabels(db, { userId, id, payeeId?, tagIds? })`: a plain batch with no CAS (no balance moves),
   allowed on transfer legs as today. Export from `index.ts`.
3. **LedgerDO: write and price inside the queue.** In `apps/api/src/ledger-do.ts`:
   - `createTransaction`/`updateTransaction` take optional `refAmount`, `payeeId` and `tagIds`. Inside `#serial`
     they run `assertOwnCategory`, `assertOwnPayee` and `assertOwnTags`; update also runs the `hasSplits` check when
     `amount` is sent. Then they price and write.
   - New methods: `setTransactionLabels`, `bulkUpdateTransactions` (moved from the route, ownership inside),
     `setSplits` (moved to `lib/splits.ts` `replaceSplits`, which keeps the sum rule with big.js and the transfer and
     category checks), `createAccount` (opening balance and credit limit priced inside; logic moved to a new
     `lib/accounts.ts`), and `adjustBalance` pricing `refAmount` itself when it is absent.
4. **Routes become thin.** In `routes/transactions.ts`, POST/PATCH validate, make one DO call, read the row back
   (with `tagIds`) and respond. Extend `createBody` with `payeeId: z.string().min(1).nullish()` and `tagIds:
   z.array(z.string().min(1)).max(20).optional()`; deduplicate `tagIds`. `bulk-update` → DO. In `routes/payees.ts`,
   PUT `/transactions/:id/payee` → `setTransactionLabels`. Same for `routes/tags.ts` PUT `/tags`, and in
   `routes/splits.ts` → `setSplits`. In `routes/accounts.ts`, POST `/accounts` and adjust-balance → DO, with no
   `computeRefAmount` left in routes. Grep check: `computeRefAmount` and `db.update(schema.transactions)` appear only
   under `lib/` or the DO.
5. **CSV import.** In `routes/import-export.ts`, the per-row `createTransaction` passes `payeeId`/`tagIds` and the
   separate `db.batch` is removed. Import as a single batch is out of scope (follow-up).
6. **Form: one request.** In `apps/web/src/components/transaction-form.tsx`, create sends one POST with `payeeId`
   and `tagIds`, and edit sends one PATCH with every changed field, labels included (only when the payee or tag
   pickers exist). No PATCH when nothing changed. The DTO type in `apps/web/src/server/api.ts` gets the new fields
   if it describes the body.
7. **Docs.** In `docs/cloudflare-port/PARITY.md`, sections 4 and 14, note that labels are saved atomically with
   the row and pricing happens inside `LedgerDO`.

## Tests

- **Step 2, `packages/ledger/test/ledger.test.ts`.** Create and update with `payeeId` + `tagIds` write both. Wrap
  `db` so every `batch()` first bumps `accounts.version`, so each CAS loses, and expect `ConcurrencyError`:
  - create leaves no transaction row and no `transaction_tags` rows;
  - update leaves the old payee, the old tags and the old balance.
    A wrapper that loses only the first attempt ends with the tags written exactly once. A move with tags works
    (`withCasPair`). `setTransactionLabels` replaces tags as a whole, and `[]` clears them.
- **Step 3, `apps/api/test/ledger-do.test.ts`.**
  - `Promise.all([ledger.revalue(), ledger.createTransaction({...no refAmount})])` after switching the base
    currency gives a `ref_amount` in the new base. The same holds for `updateTransaction` with a new amount,
    `createAccount` with an opening balance, and `adjustBalance`.
  - Foreign category, payee or tag rejects with `NotFoundError` and writes nothing.
  - `ledgerStats` attempts equal writes under parallel saves that carry tags.
- **Step 4, `apps/api/test/api.test.ts`.**
  - POST and PATCH accept `payeeId`/`tagIds` and the read-back shows them. Old bodies without them still work.
  - Another user's payee, tag or category gives 404 with nothing written.
  - PATCH `tagIds: []` clears, and `payeeId: null` clears.
  - The existing tests for PUT payee/tags/splits, `bulk-update`, `transaction_has_splits` 409,
    `splits_total_mismatch` 422 and `transfer_not_splittable` stay green unchanged. Adjust only the 404 `message`
    text if those tests assert it.
- **Step 5.** The existing import tests keep passing, and the payee and tags of imported rows are asserted.
- **Step 6, `apps/web/test/forms.test.tsx`.** Create with payee + tags calls `apiSend` once (POST with
  `payeeId`/`tagIds`). An edit that changes amount, payee and tags calls it once (PATCH), and an unchanged edit
  makes no call. A rejected POST shows the error and leaves the form filled.
- **E2E.** In `apps/web/e2e/tags.spec.ts`/`payees.spec.ts` (the form paths, via `addTransaction`), and in
  `ledger.spec.ts`, count `page.on('request')` hits to `/api/transactions*`. Create with payee + tags is exactly
  one POST, and edit is exactly one PATCH. After a reload the row shows the payee and tags. `splits.spec.ts` and
  `bulk.spec.ts` stay green.
- **Gate:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus e2e through the `dev-port` skill.

## Out of scope / follow-ups

- CSV import as a single batch. Its `refAmount` is still priced in the route before the loop (`values[index]`),
  so a revalue during an import can still store an old-base value. Fix it with the single-batch rework.
- Payee/tag deletion (`DELETE /payees/:id`, `/tags/:id`) still writes D1 directly. It is a cascade on labels, not a
  transaction write, and the FK makes a concurrent tag insert fail the whole batch.
