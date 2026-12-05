# Plan: CSV import and backup restore as single LedgerDO operations

## Goal

A CSV import and a backup restore each become one `LedgerDO` operation: queued behind every other write of the user,
priced in the base currency that is current when it runs, written all or nothing, with one balance rebuild per
affected account (the decision in `spikes/ledger-d1/README.md`). The user never sees a half-imported file, a
502 `import_interrupted`, or an import priced in a base currency that a queued `revalue()` just replaced. Routes keep
CSV parsing, column mapping, backup validation and the dry-run preview.

## Settled decisions

- **Limits** (D1 docs, checked 2026-12): 100 bound parameters and 100 KB SQL text per statement, 2 MB per string
  value, 30 s per query; a `batch()` is one transaction (a failing statement rolls back all of it) and counts as one
  query against the per-invocation limit. A DO RPC message can be at most 32 MiB.
- **Import size**: one `db.batch()` per import, so it is all or nothing. `MAX_IMPORT_ROWS = 500` stays and is the
  cap (the existing 422 `invalid_csv` "at most 500 rows per file; split the file"). Rows go into SQL as a JSON
  string expanded with `json_each` (as `labels.ts` does for tags): 100 rows per INSERT is about 50 KB of JSON and
  3 parameters, so 500 rows take about 5 transaction INSERTs plus 5 tag INSERTs. Larger files stay on the PARITY
  P2 item (Queues + R2), not here.
- **Restore size**: `MAX_RESTORE_ROWS = 20_000` and the single batch stay as they are (that is already all or
  nothing). Only the caller changes. Above the cap the response is still 422 `invalid_backup`.
- **Race guard**: the DO serializes writes, but the batch still starts with a guard as the last line of defence.
  The first statement checks that every touched account still has the version it had when read, and that the
  restore target is still empty. It makes the batch fail when the check fails, which rolls back everything.
  This replaces the `changes() = 1` chain, which cannot cover multi-row INSERTs and many accounts. The versions
  go in as one JSON parameter, so the 100-parameter limit does not depend on how many accounts there are.
  After a lost race the import retries (max 50 attempts, as `withCas`), and the restore returns
  `account_not_empty`.
- **Error codes**: `import_interrupted` (502) is removed. After this change it cannot happen, and nothing
  reads it: `apps/web/src/components/import-export-panel.tsx` shows any error through the generic `FormError`,
  and no e2e test asserts it. A failed import now writes nothing and answers through the normal error
  handler. `invalid_csv`, `account_not_empty`, `restore_conflict` and `invalid_backup` keep their status
  codes and bodies.
- **Missing rate**: the behaviour stays as it is. A row without a rate refuses the whole file with 422
  `invalid_csv` and names the row. The `'0'` in `values.push(ref ?? '0')` is never written today, because
  the route returns 422 first. The route keeps pricing as a check, so dry-run still reports missing
  rates. The DO prices again inside the queue. If the base currency changed in between and a rate is now
  missing, the DO returns the same problems and the route answers 422 `invalid_csv`. Cleaning up the
  converter is a separate candidate.
- **Payees and tags**: new names are inserted in the same batch with `ON CONFLICT DO NOTHING` (unique
  `(user_id, name)`). The rows refer to them by a `(SELECT id … WHERE user_id = ? AND name = ?)` lookup, so a
  payee created at the same moment through `/payees` is reused rather than failing the import.
- Money is TEXT decimals: deltas per account are summed with big.js and written with `toFixed()`, never as JS floats.

## Steps (one commit each)

1. **Batch guard primitive**: `packages/ledger/src/cas.ts`.
   - `whenVersionsHold(userId, versions: Map<id, number>)` returns a `CasGuard` that uses `json_each(?)`.
   - `abortUnless(db, guard)` builds the statement that makes the batch fail when the guard is false, for
     example `SELECT CASE WHEN NOT (<guard>) THEN json_extract('abort', '$') END`.
   - Export both from `index.ts`.
2. **Ledger bulk import**: new `packages/ledger/src/import.ts`, with `importTransactions(db, { userId, batchId,
   rows, newPayees, newTags })`.
   - Each row has `accountId, type, amount, refAmount, time, categoryId, payeeId | newPayee, tagIds,
     newTags, note`.
   - Read the touched accounts, then build one batch in this order: `abortUnless(versions)`, payees, tags,
     transactions in chunks via `json_each`, `transaction_tags` (existing ids plus a name lookup for new
     tags), `import_batches` with its links, then one `UPDATE accounts` per account that sets the new
     balance and `version + 1`.
   - After commit, run `rebuildBalances` once per account.
   - Refuse more than 500 rows with `ValidationError`.
   - Return the ids. Count one `ledgerStats` attempt per try.
3. **`LedgerDO.importTransactions(input)`** in `apps/api/src/ledger-do.ts`, inside `#serial`.
   - Run `assertOwnCategory` per distinct category, `assertOwnPayee`, and `assertOwnTags` (union).
   - Build one `refConverter` inside the queue and price every row.
   - If any rate is missing, return `{ ok: false, error: 'invalid_csv', problems }` and write nothing.
   - Otherwise return `{ ok: true, batchId, imported }`.
4. **Import route**: `apps/api/src/routes/import-export.ts`.
   - Keep the read, mapping, validation, pricing check and dry run.
   - Replace `createNamed`, the per-row loop, the batch recording and `import_interrupted` with one DO
     call.
   - Map `ok: false` to 422 `invalid_csv` with `headers` and `mapping`.
   - Delete `createNamed` and `CHUNK` if nothing else uses them.
5. **Restore through the DO**: `apps/api/src/lib/restore.ts` and `apps/api/src/routes/account-data.ts`.
   - Split `restoreStatements` into `parseBackup(backup)`, which is pure, runs in the route and throws
     `InvalidBackupError`, and `restoreStatements(db, userId, parsed)`.
   - The batch starts with `abortUnless(user has no accounts and no transactions)`.
   - Add `LedgerDO.restoreBackup(parsed)` inside `#serial`. It checks emptiness, runs the batch, and maps
     UNIQUE/PK to `restore_conflict`, other constraint errors to `invalid_backup`, and the guard to
     `account_not_empty`. It returns a union, not a thrown error, because a D1 `cause` does not survive RPC.
   - It then runs `rebuildBalances` once per restored account.
   - The route keeps its cheap emptiness pre-check and maps the union to the current responses.
6. **Docs**:
   - `docs/cloudflare-port/PARITY.md` §14: one batch through `LedgerDO`, priced in the queue,
     `import_interrupted` removed.
   - `GLOSSARY.md`: an **Import batch** entry.

## Tests

- **Step 1** (`packages/ledger/test/ledger.test.ts`): a batch guarded by `abortUnless` writes nothing when one
  version moved, and everything when none did. The guard takes one parameter for 40 accounts.
- **Step 2** (same file):
  - 3 accounts and payee/tag reuse plus creation: balances equal the big.js sums, there is exactly one
    `balances` rebuild per account, and `version` rises by 1 per account.
  - **Atomicity**: one row with an unknown `categoryId` (FK failure) leaves no transactions, payees,
    tags, import batch or links, and no balance or version change.
  - `losing(1)` retries and succeeds. `losing()` throws `ConcurrencyError` and leaves nothing.
  - 500 rows succeed and 501 are refused.
  - A name that already exists as a payee is reused (no duplicate).
- **Step 3** (`apps/api/test/ledger-do.test.ts`, the "saving a transaction" patterns):
  - `switchBase()` then `Promise.all([ledger.revalue(), ledger.importTransactions(...)])` prices rows in
    PLN (`'36'`).
  - The new base without a rate returns `invalid_csv` and writes nothing.
  - Another user's category, payee or tag gives `NotFoundError` and writes nothing.
  - `stats()` attempts equal writes.
- **Step 4** (`apps/api/test/api.test.ts`, "csv export and import"): the existing tests pass. Add an import whose
  third row fails in the batch, which returns an error with zero rows and no batch. Undo still trashes the whole
  batch.
- **Step 5**:
  - In `ledger-do.test.ts`, `Promise.all([ledger.createAccount(...), ledger.restoreBackup(parsed)])` gives
    exactly one of: the restore applied in full, or `account_not_empty` with only the new account. A D1 wrapper
    that inserts an account just before the batch (the `losing()` idea) gets `account_not_empty` and the
    restore writes nothing.
  - In `api.test.ts`, the existing restore tests (`account_not_empty`, `restore_conflict`, version 99,
    `invalid_backup`) pass unchanged.
- **e2e** (per-worktree port via `dev-port`): `apps/web/e2e/import-export.spec.ts` and `delete-account.spec.ts`
  ("…the backup restores everything") pass unchanged.

## Risks

- The `json_extract` abort is a trick. Wrap it in one named helper with its own test, and check it in
  `wrangler dev --remote` against real D1, not only Miniflare.
- A 20 000-row restore is about 5 000 statements in one batch, close to the 30 s query limit. Time it
  once locally before merging. If it is too slow, lower `MAX_RESTORE_ROWS`, and do not split the batch.
- Rate lookups: up to 500 distinct currency-days per import, run in the route and again in the DO. That
  fits the 1 000 queries per invocation on Workers Paid, but not the Free plan's 50. That is the same as
  today.
- `rebuildBalances` stays a separate, idempotent batch after the commit. If it fails, the history is stale
  but the balance is correct, as it is today.
