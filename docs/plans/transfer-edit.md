# Transfer edit and permanent delete

Branch: `feat/transfer-edit`, cut from `origin/staging`, PR into `staging`.
Roadmap: `docs/plans/moneymatter-gap-roadmap.md`, Phase 4, P0 "transfer editing (opus, LedgerDO)".
PARITY: `docs/cloudflare-port/PARITY.md` section 5, row "Edit, trash and delete a whole transfer (both legs)".
Implementer: **`model: opus`**. The work touches the ledger, the Durable Object and money.
Size: M (one PR, six commits).

## Goal

Today a transfer can be created, trashed and restored, but never edited. A transfer in the trash can be deleted for good only by the daily purge.
After this change the user can:

- open any transfer leg in the transaction list and edit the whole transfer: both accounts, both amounts, the date and the note. Both legs and up to four account balances change in one atomic step;
- delete a trashed transfer permanently from the trash. Both legs go together.

Upstream is the behaviour spec only (roadmap ground rules 1 and 2). Upstream code is not copied. The new code is for Workers, D1 and `LedgerDO`.

Out of scope:

- Linking two existing transactions into a transfer, or splitting a transfer back into two transactions (upstream `PUT /transactions/link` and `PUT /transactions/unlink`). This becomes a new P1 row in PARITY.md.
- Rounding of entered amounts to the currency's decimals and half-even rounding of ref amounts (see "Open questions").

## Facts found while planning (they shape the plan)

1. **`rebuildBalances` already rebuilds an account's whole history** (`packages/ledger/src/balances.ts:16`). So a date change needs no special "old date" handling. Rebuilding every affected account after the write is enough.
2. **The ledger never rounds amounts to currency decimals today.** `positiveAmount` only normalizes. `currencies.decimals` exists (`packages/db/src/schema/currencies.ts:10`, JPY = 0 in `0002_seed_currencies.sql`). This plan rounds only where upstream's acceptance test needs it: a kept amount that moves to another currency.
3. **`computeRefAmount` rounds half-up** (`apps/api/src/lib/ref-amount.ts:47`, big.js default). Upstream rounds converted values half-even. This is an existing gap for every ref amount, not new here. It stays out of scope and is listed as an open question.
4. **The ref amount is computed in the route, outside the DO** (`apps/api/src/routes/transactions.ts:277`). `PUT /settings` writes the new base currency and then queues `revalue()` in the DO (`routes/currencies.ts:58-73`). A transfer request that read the old base before that write, but reaches the DO after the revaluation, stores a ref in the old base. If the ref is computed **inside** the DO's queue, this cannot happen. Either the write runs before the revaluation is queued, and the revaluation fixes it later, or it runs after and reads the new base. This plan does that for transfer create and edit. Plain transactions keep the gap. It belongs to the PARITY section 2 row "Lock on changes during revaluing (`checkBaseCurrencyLock`)".
5. **A leg's rows change only together with its account's `version`.** That holds for `setTransferTrashed`, for the new `updateTransfer`, and for the DO serialising every write. `bulk-update` changes category, note and exclude flags only, and it already skips nothing for legs, but it never changes amounts or accounts. The leg guard below protects even against writers that bypass the DO.
6. **`@mt/shared` has no zod today.** Route schemas live in the route files. Roadmap item 2.6 already plans "a zod schema in `@mt/shared`", so adding zod there follows the roadmap. Its money check cannot use `normalizeMoney` (that is in `@mt/db`, server-only), so it uses the same pattern as a regex.
7. **The web client can fetch directly:** `apiGet` in `apps/web/src/lib/api-client.ts`. A confirm dialog already exists: `ConfirmDialog` in `apps/web/src/components/row-actions.tsx`.
8. **The ledger README is stale.** `packages/ledger/README.md:17` says editing and whole-transfer trash are "not ported yet". Fix it in the docs commit.

## Changes

### 1. API contract (`packages/shared`)

New file `packages/shared/src/transfers.ts`, re-exported from `packages/shared/src/index.ts`. Add `"zod": "^4.0.0"` to `packages/shared/package.json` `dependencies` (the same range as `apps/api`), then run `pnpm install`.

```ts
import { z } from 'zod';

/** Unsigned decimal within DECIMAL(36,18). The API normalizes it; the ledger checks it is above zero. */
const unsignedMoney = z
  .string()
  .regex(/^\d{1,18}(\.\d{1,18})?$/, 'must be a decimal string with at most 18 integer and 18 fractional digits');

/**
 * Edit of a whole transfer. Every field is optional; at least one must be present.
 * One currency: the legs always carry the same amount, so one sent amount sets both.
 * Two currencies: changing an amount needs both amounts.
 */
export const updateTransferBody = z
  .object({
    fromAccountId: z.string().min(1).optional(),
    toAccountId: z.string().min(1).optional(),
    fromAmount: unsignedMoney.optional(),
    toAmount: unsignedMoney.optional(),
    /** Base-currency value. Computed from the source leg when omitted and its amount, currency or day changes. */
    refAmount: unsignedMoney.optional(),
    time: z.iso.datetime().optional(),
    note: z.string().max(2048).nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), { message: 'nothing to update' })
  .refine((b) => !b.fromAccountId || b.fromAccountId !== b.toAccountId, {
    message: 'a transfer needs two different accounts',
    path: ['toAccountId'],
  });
export type UpdateTransferBody = z.infer<typeof updateTransferBody>;

/** Both legs of a transfer as one object. Money is a decimal string; `time` is ISO 8601. */
export interface TransferDto {
  transferId: string;
  fromTransactionId: string;
  toTransactionId: string;
  fromAccountId: string;
  toAccountId: string;
  fromCurrencyCode: string;
  toCurrencyCode: string;
  fromAmount: string;
  toAmount: string;
  /** Same value on both legs: the source amount in the base currency. */
  refAmount: string;
  time: string;
  note: string | null;
  trashed: boolean;
}
```

Endpoints (all in `apps/api/src/routes/transactions.ts`, next to the existing `/transfers` routes):

| Method and path                 | Body                 | Success                                    | Errors                                                                                                                     |
| ------------------------------- | -------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `GET /transfers/:transferId`    | -                    | 200 `TransferDto` (also for a trashed one) | 404 unknown or another user's                                                                                              |
| `PATCH /transfers/:transferId`  | `UpdateTransferBody` | 200 `TransferDto` (both legs, after edit)  | 422 validation (body, same account, cross-currency partial amount, trashed, rounds to zero, no rate), 404, 409 concurrency |
| `DELETE /transfers/:transferId` | -                    | 204                                        | 404; 409 `ConflictError` when either leg is not in the trash                                                               |
| `POST /transfers` (existing)    | unchanged            | unchanged                                  | unchanged; `refAmount` is now computed inside the DO                                                                       |

The route validates with `validate('json', updateTransferBody)` (`apps/api/src/lib/validation.ts`) and turns `time` into a `Date` before the DO call. Error statuses come from the error names, as today (`apps/api/src/lib/errors.ts`).

### 2. Ledger (`packages/ledger`)

**`src/errors.ts`**: add `ConflictError` (`name = 'ConflictError'`). Export it from `src/index.ts`. Map it to 409 in `apps/api/src/lib/errors.ts`.

**`src/cas.ts`**

- `casBalances`: `alsoRequire` becomes an array `{ accountId; version }[]` (one `(SELECT version ...) = ?` per entry). Add an optional `guard?: { sql: string; params: (string | number)[] }`, appended as ` AND (<sql>)`. Update the two existing callers (`transfers.ts` `setTransferTrashed`, `transactions.ts` `updateTransaction`) to pass a one-item array.
- New `withCasSet`:

```ts
export interface CasSetPlan {
  /** Balance change per account id; an account with no entry still gets a CAS (it is locked, delta 0). */
  deltas: Map<string, { delta: Big; refDelta: Big }>;
  /** Extra condition on the first CAS, such as "the transfer legs are as they were read". */
  guard?: { sql: string; params: (string | number)[] };
  /** Run after the CAS statements in the same batch; each must end with `AND changes() = 1`. */
  followUps: D1PreparedStatement[];
}

/**
 * Commits a write that touches several accounts of one user atomically. The first statement moves the first
 * account and asserts the version of every other account (and `guard`); each next CAS runs only if the previous
 * one changed a row; follow-ups come last. Retries when the first CAS loses.
 */
export async function withCasSet(
  db: D1Database,
  p: {
    userId: string;
    accountIds: readonly string[]; // deduplicated inside, 1 to 4 ids
    plan: (accounts: ReadonlyMap<string, AccountState>) => Promise<CasSetPlan | null>; // null = nothing to write
  },
): Promise<boolean>; // true when it wrote
```

Each attempt: `ledgerStats.attempts++`, then read all accounts (`readAccount`, in parallel), then `await plan(states)`. If the plan is `null`, return `false`. Otherwise run one `db.batch`: CAS 1 (with `alsoRequire` = all other ids and `guard`), then CAS 2..n (`onlyIfPreviousChanged`), then the follow-ups. If `results[0].meta.changes === 1`, do `ledgerStats.writes++` and return `true`. After `MAX_ATTEMPTS` (50), throw `ConcurrencyError`.

D1 limits: CAS 1 binds 5 + 3 x 3 (other accounts) + 10 (guard) = 24 parameters, under the 100 limit. The batch has at most 4 CAS + 2 leg updates = 6 statements.

**`src/transfers.ts`**

New input type and function:

```ts
export interface UpdateTransferInput {
  userId: string;
  transferId: string;
  fromAccountId?: string;
  toAccountId?: string;
  fromAmount?: string;
  toAmount?: string;
  refAmount?: string;
  time?: Date;
  note?: string | null;
  /** Prices the source amount in the base currency; called only when the ref must change and none was sent. */
  price: (p: { currencyCode: string; amount: string; time: Date }) => Promise<string>;
}
export async function updateTransfer(db: D1Database, input: UpdateTransferInput): Promise<void>;
```

The algorithm, step by step:

1. Read both legs: `SELECT id, account_id, currency_code, type, amount, ref_amount, time, note, deleted_at FROM transactions WHERE transfer_id = ? AND user_id = ?`. A missing expense or income leg throws `NotFoundError`. A trashed leg throws `ValidationError('a transfer in the trash cannot be edited; restore it first')`. The expense leg is always "from" and the income leg is always "to", so editing never swaps the roles (upstream tests 1291 and 1378).
2. The new accounts are `from' = input.fromAccountId ?? old from` and `to' = input.toAccountId ?? old to`. If they are equal, throw `ValidationError('a transfer needs two different accounts')`. A swap (from and to exchanged) is allowed.
3. Call `withCasSet` with `accountIds = [old from, old to, from', to']` (2 to 4 distinct ids). Inside `plan(states)`:
   1. Re-read the legs (same query). If the legs now sit on an account outside the CAS set, throw `ConcurrencyError` (this can only happen when a writer bypasses the DO).
   2. Get the currencies from the account states (`from'.currencyCode`, `to'.currencyCode`). Get their `decimals` with one query: `SELECT code, decimals FROM currencies WHERE code IN (?, ?)`.
   3. Resolve the amounts with `resolveTransferAmounts` (a pure exported function, rules in the table below).
   4. Set `time' = input.time ?? old time` and `note' = input.note === undefined ? old note : input.note`.
   5. Ref: if `input.refAmount` was sent, use `positiveAmount(input.refAmount)`. Otherwise, if the source currency, the source amount or the UTC day (`utcDay`) changed, use `positiveAmount(await input.price({ currencyCode: from' currency, amount: f1, time: time' }))`. Otherwise keep the old ref.
   6. If nothing differs from the stored legs (accounts, amounts, ref, time, note), return `null`. A no-op edit writes nothing.
   7. Deltas, with big.js, added up per account id (a swap or a shared account adds up naturally):
      - old from: `+f0`, ref `+r0` (undo the expense)
      - old to: `-t0`, ref `-r0` (undo the income)
      - from': `-f1`, ref `-r1`
      - to': `+t1`, ref `+r1`
   8. Guard (the legs are exactly as read, and still live):
      ```sql
      (SELECT COUNT(*) FROM transactions
        WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NULL
          AND ((id = ? AND account_id = ? AND amount = ? AND ref_amount = ?)
            OR (id = ? AND account_id = ? AND amount = ? AND ref_amount = ?))) = 2
      ```
   9. Two follow-ups, one per leg, each guarded by `changes() = 1`:
      ```sql
      UPDATE transactions
      SET account_id = ?, currency_code = ?, amount = ?, ref_amount = ?, time = ?, note = ?,
          updated_at = unixepoch('subsec') * 1000
      WHERE id = ? AND user_id = ? AND transfer_id = ? AND changes() = 1
      ```
      The expense leg gets `from'`, its currency, `f1`, `r1`. The income leg gets `to'`, its currency, `t1`, `r1`. Both get `time'` and `note'`. `type`, `transfer_nature` and `transfer_id` are not touched.
4. If `withCasSet` wrote, call `rebuildBalances` for every id in the set. This also covers the old date, because the rebuild is a full rebuild.

Amount rules (`resolveTransferAmounts`). Here `F` and `T` are the sent amounts (after `positiveAmount`), `f0` and `t0` are the stored ones, and "kept, rounded" means `new Big(old).round(decimals, Big.roundHalfUp)` with the new currency's decimals, used only when that leg's currency changed:

| Final currencies | Sent       | Result                                                                                                                                                                |
| ---------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| same             | F and T    | must be equal, else `ValidationError('in one currency both legs carry the same amount')`; `f1 = t1 = F`                                                               |
| same             | F only     | `f1 = t1 = F` (mirror, upstream test 268)                                                                                                                             |
| same             | T only     | `f1 = t1 = T`                                                                                                                                                         |
| same             | none       | `f1 = t1 =` kept source amount (rounded if its currency changed). A pair that was cross-currency becomes equal; the source leg defines the value.                     |
| different        | F and T    | `f1 = F`, `t1 = T` (upstream test 339)                                                                                                                                |
| different        | one of F/T | `ValidationError('fromAmount and toAmount are both needed when the accounts use different currencies')` (upstream `destinationAmountRequiredCrossCurrency`, test 304) |
| different        | none       | each leg keeps its amount, rounded if its currency changed (upstream `transfer-destination-currency.e2e.ts:6`)                                                        |

If a rounded kept amount is 0, `positiveAmount` throws `ValidationError`. The message names the field and says to send it.

New `deleteTrashedTransfer(db, { userId, transferId }): Promise<void>`:

1. Read the legs (`id, deleted_at`). None means `NotFoundError`. Any leg with `deleted_at IS NULL` means `ConflictError('only a transfer in the trash can be deleted')`.
2. Run `DELETE FROM transactions WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM transactions WHERE transfer_id = ? AND user_id = ? AND deleted_at IS NULL)`.
3. No balance moves and no rebuild: trashed rows count nowhere. Tags and splits go with the rows (`ON DELETE CASCADE`).

Export `updateTransfer`, `UpdateTransferInput`, `deleteTrashedTransfer`, `resolveTransferAmounts`, `withCasSet`, `ConflictError` from `src/index.ts`. `bulk.ts` stays as it is (it still skips legs). Update its doc comment to say transfers are deleted through `deleteTrashedTransfer`.

### 3. Durable Object (`apps/api/src/ledger-do.ts`)

All three methods run inside `#serial`:

- `createTransfer(input: Omit<WithoutUser<CreateTransferInput>, 'refAmount'> & { refAmount?: string })`: when `refAmount` is missing, compute it inside the queue with `computeRefAmount(getDb(env.DB), { userId, currencyCode: await accountCurrency(db, userId, input.fromAccountId), amount: input.fromAmount, time: input.time })` (both in `apps/api/src/lib/ref-amount.ts`). Then call the ledger `createTransfer`.
- `updateTransfer(transferId: string, patch: Omit<WithoutUser<UpdateTransferInput>, 'transferId' | 'price'>)`: calls the ledger `updateTransfer` with `price: (p) => computeRefAmount(getDb(this.env.DB), { userId, ...p })`. The callback stays inside the DO. Only plain data crosses the RPC.
- `deleteTransfer(transferId: string)`: calls `deleteTrashedTransfer`.

### 4. Routes (`apps/api/src/routes/transactions.ts`)

- `POST /transfers`: remove the `computeRefAmount` call from the route. Pass `body` (with an optional `refAmount`) to the DO.
- `GET /transfers/:transferId`: `readTransferDto(db, userId, transferId)` from a new `apps/api/src/lib/transfers.ts`. It runs one Drizzle select on `transactions` by `transferId` and `userId`, builds the DTO from the expense leg (from) and the income leg (to), and throws `NotFoundError` unless both legs exist.
- `PATCH /transfers/:transferId`: validate, call `LEDGER.getByName(userId).updateTransfer(id, { ...body, time })`, then answer `readTransferDto`.
- `DELETE /transfers/:transferId`: call `deleteTransfer`, then answer 204.

- `GET /transactions`: every row carries `transferCurrencyCode`, the currency of the transfer's other leg, or `null` on an ordinary transaction. It is a correlated subquery on `transactions` by `transfer_id` (indexed) in the same select, not a query per row. The other leg is matched whatever its `deletedAt`, so trashed legs (`?trashed=true`) get it too. `TransactionDto` in `@mt/shared` has the field. No schema change.

### 5. Web (`apps/web`), shadcn only, tokens only, minimal edits

`feat/kumo-foundation` may merge first and changes component classes. Add **no new class strings** beyond the ones already used in these files, and reuse existing components (`FormDialog`, `ConfirmDialog`, `RowActions`, `TransferForm`). If kumo-foundation merged first, rebase and keep its classes.

- `components/transfer-form.tsx`: new optional prop `transfer?: TransferDto` (edit mode).
  - Initial values come from it: accounts, date `transfer.time.slice(0, 10)`, sent amount, received amount (shown only when the currencies differ, as now) and note.
  - On submit, send `PATCH /api/transfers/${transferId}` with `fromAccountId`, `toAccountId`, `fromAmount`, `toAmount` (equal to `fromAmount` when the currencies match, as on create) and `note`.
  - Send `time` only when the date field changed, so an untouched date keeps its exact time.
  - In edit mode the submit button reads "Save transfer" and the form does not call `form.reset()`.
- `components/transactions-table.tsx`:
  - Line 235: drop `&& !transaction.transferId`, so legs get the Edit action.
  - New prop `onDeleteTransfer?: (t: TransactionDto) => void`. When it is set and `transaction.transferId` is present, add a destructive item "Delete permanently" (icon `Trash2`).
  - Include the new prop in `hasActions`.
  - Bulk checkboxes stay hidden for legs.
- `routes/_app/transactions.tsx`:
  - `onEdit`: a leg opens a `FormDialog` titled "Edit transfer" at once, showing `TransferFormSkeleton` with 5 fields, or 6 when the transfer is in two currencies (`useEditTransfer` in `components/edit-transfer-dialog.tsx`). `listedAsCrossCurrency` (`lib/transfers.ts`) compares a leg's `currencyCode` with its `transferCurrencyCode`, so one listed leg is enough (a list filtered by one account); it still compares two listed legs when that field is missing. It then calls `apiGet<TransferDto>('/api/transfers/' + transferId)` and swaps in `<TransferForm bare transfer={...} />`. A fetch error closes the dialog and goes to the page's `FormError`. Other rows behave as now. A leg's row actions are named "transfer …" ("Edit transfer Rainy day"; without a note "Edit transfer USD 2,340.10 from Main current account to Credit card", via `transferName`).
  - In the trash view, pass `onDeleteTransfer`. It opens `ConfirmDialog` with a title that names the transfer (`deleteTransferTitle`): the note when there is one, otherwise the amount sent and both accounts. The body is "Both legs are removed. This cannot be undone." and the confirm label "Delete transfer". On confirm, send `apiSend('DELETE', ...)` and then `refresh()`. Errors show inside the dialog.
  - `refresh()` also clears the transfer being edited or deleted.

## Steps

Tests come first in each commit. Run `pnpm -F <pkg> test` after each step.

1. Cut `feat/transfer-edit` from `origin/staging`. Copy this plan into it (`docs/plans/transfer-edit.md`).
2. Ledger CAS:
   - Write the `withCasSet` tests (below). They fail.
   - Make `alsoRequire` an array, add `guard`, add `withCasSet` and `ConflictError`, update the two callers.
   - The existing ledger tests stay green.
3. Ledger transfer edit and delete:
   - Write the `resolveTransferAmounts`, `updateTransfer` and `deleteTrashedTransfer` tests. They fail.
   - Implement both functions and the exports.
   - Update `packages/ledger/README.md` (fact 8).
4. Shared contract: add zod and `transfers.ts`, re-export it from the index. Run `pnpm -F @mt/shared typecheck`.
5. API:
   - Write the API tests and the DO tests. They fail.
   - Add the DO methods, `lib/transfers.ts`, the routes and the error mapping.
   - Move the ref computation for `POST /transfers` into the DO.
6. Web:
   - Update `apps/web/e2e/transfers.spec.ts` and add the unit tests. They fail.
   - Change `transfer-form.tsx`, `transactions-table.tsx` and `routes/_app/transactions.tsx`.
7. Docs: PARITY.md and the roadmap edits below. Re-check the whole of both files (LEARNINGS: legend statuses only, summary = highest open row, the two docs agree).
8. Gate: `pnpm format:check && pnpm typecheck && pnpm test`, then `E2E_PORT=<port> pnpm -F @mt/web e2e` on your own port, with the origin in `TRUSTED_ORIGINS`. Run `pnpm format` after typecheck and do not commit `.astro` churn.

Commits, in order:

1. `docs: plan for transfer edit and permanent delete`
2. `ledger: commit writes over a set of accounts (withCasSet)`
3. `ledger: edit a transfer and delete a trashed one`
4. `shared: UpdateTransferBody and TransferDto`
5. `api: GET, PATCH and DELETE /transfers/:transferId; price transfers inside LedgerDO`
6. `web: edit transfers and delete them from the trash`
7. `docs: transfer edit in PARITY.md, roadmap and ledger README`

## Tests

### Ledger unit tests (`packages/ledger/test/ledger.test.ts`, vitest workers pool)

Use `checkInvariant` on every touched account and `history()` for the balance rows. Seed `JPY` with `decimals = 0` where a test needs it. Use a fake `price` such as `async (p) => new Big(p.amount).times(4).toFixed()` and count its calls.

`withCasSet`:

- writes deltas on 3 accounts atomically. `attempts === writes === 1`.
- a `plan` that bumps a third account's version on the first call (`UPDATE accounts SET version = version + 1`): the first batch writes nothing, the second wins. `attempts === 2`, `writes === 1`, the balances are correct.
- `plan` returning `null` writes nothing and returns `false`.

`resolveTransferAmounts` (pure, one test per row of the rules table): mirror F, mirror T, both equal, both unequal (error), cross with one amount (error), cross with both, cross with none and a changed currency (USD `10.5` to JPY gives `11`, half-up), cross to same with none sent (the source amount wins), rounding to 0 (error).

`updateTransfer`:

- **amount only, same currency**: 30 to 40 mirrors to both legs. Balances move by 10. The ref is recomputed once (`price` called once). The history is rebuilt.
- **cross currency**: one amount gives a `ValidationError`, and the legs, balances and versions are unchanged. Both amounts are accepted.
- **both accounts change** (A to B becomes C to D, 4 accounts): A and B return to their pre-transfer balances. C and D carry the new amounts. The legs' `account_id` and `currency_code` are updated. All four invariants are ok. All four histories are rebuilt (A and B have no transfer rows left).
- **swap** (A to B becomes B to A): the deltas add up per account.
- **currency change**: the target moves from a USD to a PLN account with both amounts. The income leg's `currency_code` becomes PLN. The ref is unchanged when the source amount and day are unchanged (`price` not called).
- **date change rebuilds balances**: moving the transfer from 2026-01-10 to 2026-02-10 removes the January balance row and adds the February one on both accounts. The current balances are unchanged. The ref is recomputed for the new day.
- **note only**: no `price` call, balances unchanged, the note is on both legs.
- **no-op**: sending the stored values writes nothing (`writes` unchanged, versions unchanged).
- **roles kept**: after any edit the expense leg is still on the source and the income leg on the target.
- **trashed**: `ValidationError`. **Unknown or another user's** transfer: `NotFoundError`. **Only one leg present** (insert a lone leg by hand): `NotFoundError`. **Same accounts**: `ValidationError`. **Sent `refAmount`** is used as it is, and `price` is not called.
- **concurrent edit, CAS conflict**:
  - (a) A `price` callback that, on its first call, records a transaction on the target account (bumping its version). The first batch loses, the retry wins. `attempts === 2`, and the invariants are ok.
  - (b) A `price` callback that, on its first call, rewrites a leg's `amount` directly without a version bump. The guard makes the first batch a no-op (no balance moved). The retry reads the new leg. The final balances match the legs.
  - (c) Two `updateTransfer` calls in `Promise.all` without a DO. Both commit, and the invariants are ok on every account.

`deleteTrashedTransfer`: it deletes both trashed legs and leaves the balances and history unchanged. It throws `ConflictError` when the transfer is live, and `NotFoundError` for an unknown or another user's transfer. The tags of the legs are gone too.

### API tests (`apps/api/test/api.test.ts`, new `describe('editing transfers')` and `describe('deleting transfers')`)

They mirror the upstream acceptance cases (`legacy/moneymatter/packages/backend/src/controllers/transactions.controller/update-transaction.e2e.ts`). Use the existing rates fixture (EUR/USD 1.25, EUR/PLN 4.5, EUR/JPY 160) and `setBase`.

| Upstream                                          | Our test                                                                                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 92                                                | moving the target to another account: three account balances are right, and the income leg takes the new account's currency                                        |
| 191/192 (EUR to UAH becomes EUR to USD, base USD) | **divergence**: our ref stays "source amount at the day's rate" (EUR x rate), not the USD leg's amount. Assert our value and name the divergence in the test title |
| 226 (UAH to EUR becomes USD to EUR, base USD)     | the source is now USD, so the ref equals the USD amount (same as upstream)                                                                                         |
| 268/269                                           | same currency, amount only: the target mirrors, and the refs are equal on both legs                                                                                |
| 304                                               | cross currency, one amount: 422, and both legs and both balances are unchanged                                                                                     |
| 339                                               | cross currency, both amounts: 200, and the ref is recomputed from the source                                                                                       |
| 1291/1378                                         | an edit started from the income leg's row (the same `transferId`) keeps the expense leg as expense and the income leg as income                                    |
| 1157 (orphan leg)                                 | not reachable here (no unlink yet). A transfer id with no legs answers 404                                                                                         |
| `transfer-destination-currency.e2e.ts:6`          | moving the target to a JPY account without amounts keeps the amount, rounded to 0 decimals half-up                                                                 |

Also:

- PATCH answers 200 with a `TransferDto`.
- 422 for an empty body, for the same account twice, and for a trashed transfer.
- 404 for another user's transfer.
- No rate for the new day: 422 with "send refAmount".
- GET returns the DTO, also for a trashed transfer.
- DELETE: 409 while live, 204 after trash, then GET answers 404, and the balances are unchanged by the delete.
- Empty state: `GET /transfers/missing` and `DELETE /transfers/missing` both answer 404.
- `GET /transactions?accountId=` gives a USD-to-EUR leg `transferCurrencyCode` EUR (and the EUR leg USD), an ordinary row `null`; `?trashed=true` gives both trashed legs their counterpart currency.

### DO tests (`apps/api/test/ledger-do.test.ts`)

- An edit and a delete run through the same queue as the other writes: under parallel load, `attempts === writes`.
- `createTransfer` without `refAmount` prices it inside the DO (base PLN, EUR target, the expected ref).

### Web unit tests (`apps/web/test`)

- `forms.test.tsx`, `TransferForm` edit mode:
  - it starts with the transfer's values and sends PATCH with both accounts and amounts;
  - it leaves out `time` when the date is untouched;
  - it shows the received amount only for two currencies.
- `components.test.tsx`, `TransactionsTable`:
  - a leg now has the Edit action and still no checkbox;
  - in the trash, a leg's menu has "Delete permanently" when `onDeleteTransfer` is set, and a plain row does not.
- `lib.test.ts`:
  - `listedAsCrossCurrency` tells two currencies from one listed leg by `transferCurrencyCode`, and from two listed legs when that is missing;
  - `shortenNote` keeps flags and family emoji whole (grapheme clusters), and a note of only dots or dashes keeps its cut instead of becoming a bare "…".

### e2e (`apps/web/e2e/transfers.spec.ts`)

- Change the existing assertions: a leg now **has** an Edit action, but still no bulk checkbox.
- New test, "a transfer is edited as a pair":
  1. Create Wallet (100) to Savings (0), 30, with a note.
  2. Click Edit on a leg. The dialog "Edit transfer" shows 30 and the note.
  3. Set 45 and a new note, then save.
  4. Both rows show 45 and the new note.
  5. Accounts show Wallet 55 and Savings 45.
- New test, "a trashed transfer is deleted for good":
  1. Trash the transfer and show the trash.
  2. Choose "Delete permanently" in the row menu. The confirm dialog appears. Confirm it.
  3. The trash is empty. The balances stay 100 and 0.
- New test, "a two-currency transfer listed by one leg keeps its edit sheet height while it loads": on `/transactions?accountId=<Wallet>` at 375px, with the GET held open, the placeholder has 6 fields, and the sheet's height is the same once the form arrives.
- Error case: editing to the same account in both selects shows the API message in the dialog.

## Data and money

- **No schema change and no migration.** The columns used are `transactions.account_id`, `currency_code`, `amount`, `ref_amount`, `time`, `note`, and the existing `transactions_transfer_idx`.
- **Amounts stay TEXT decimals.** Every value goes through `positiveAmount` (which uses `normalizeMoney`). All math is big.js (`plus`, `minus`, `round(d, Big.roundHalfUp)`). No `Number()` and no float anywhere. Kept amounts round half-up to the target currency's `decimals`. Ref amounts come from `computeRefAmount` as today.
- **The ref model stays ours:** one ref per transfer, from the source amount at the day's rate, mirrored on both legs. `apps/api/src/lib/revalue.ts:17` relies on it. Upstream prices each leg on its own. This divergence is recorded in PARITY.md.
- **Writes through `LedgerDO`:** `createTransfer` (now with the ref computed inside), `updateTransfer`, `deleteTransfer`. The route only validates and reads.
- **Atomicity:** one `db.batch` carries every CAS (up to 4 accounts), the leg guard and both leg updates. The `balances` rebuild runs after it, as a separate idempotent step, as everywhere else.

## Risks

| Risk                                                                                              | How we would notice / what limits it                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The CAS chain moves balances but a leg update does not apply (a corrupt ledger)                   | The leg guard is in CAS 1, so the whole batch is conditional on the legs being as read. `checkInvariant` runs in every ledger test. The guard test (b) covers it.                                          |
| Deltas wrong in the swap or shared-account cases                                                  | Deltas are added up per id. The swap and 4-account tests check the invariants.                                                                                                                             |
| The ref computed in the old base during a base-currency change                                    | Computed inside the DO (fact 4). A DO test prices inside the queue. Plain transactions still compute in the route; that is PARITY section 2 "Lock on changes during revaluing", P0.                        |
| Moving `refAmount` computation into the DO changes `POST /transfers` error timing                 | Same errors (404 account, 422 missing rate), now thrown from the DO with the same names. The existing transfer API tests must stay green.                                                                  |
| D1 limits                                                                                         | At most 24 bound parameters in a statement and 6 statements in the batch. The 4-account test exercises the maximum.                                                                                        |
| A cross-currency pair silently keeps a number in a new currency (an account move with no amounts) | That is upstream behaviour. The UI always sends both amounts. Open question 3.                                                                                                                             |
| zod in `@mt/shared` grows the web bundle                                                          | The web imports only types from this file. Compare the `pnpm -F @mt/web build` client chunk size before and after. If zod appears in it, move the schema behind a subpath export (`@mt/shared/transfers`). |
| Splits on legs                                                                                    | Already refused by the splits route. The leg update never touches splits.                                                                                                                                  |
| A conflict with `feat/kumo-foundation` in the web files                                           | No new class strings. Rebase if it merges first.                                                                                                                                                           |

## PARITY.md and roadmap edits

PARITY.md is in English. Write the new text in English.

1. Header: `As of <date> (after PR #<this PR>)`.
2. Section 5, row "Edit, trash and delete a whole transfer (both legs)" becomes:
   `| Edit, trash and delete a whole transfer (both legs) | Done | - | `PATCH /transfers/:transferId`changes both legs and up to 4 accounts atomically in`LedgerDO`; `DELETE /transfers/:transferId`only for a transfer in the trash; editing and permanent deletion in the UI.`refAmount`: one value from the source leg's amount at the day's rate, the same on both legs (upstream computes each leg separately, test 192) |`
3. Section 5, new row:
   `| Link and unlink two transactions as a transfer | Missing | P1 / M | Upstream `PUT /transactions/link`and`PUT /transactions/unlink`; new code through `LedgerDO` |`
4. Summary: `| Transfers | In progress | P1 |`. The highest open row in section 5 is now link/unlink, P1.
5. "Order of work", line "Remaining P0": remove "transfer editing (both legs in `LedgerDO`), ".
6. Roadmap `docs/plans/moneymatter-gap-roadmap.md`:
   - In "Findings", "Done on staging": add "transfer editing and permanent delete of a trashed transfer".
   - In "Left to port", P0: remove "transfer editing (both legs in LedgerDO)". In P1: add "linking and unlinking transactions as a transfer".
   - In "Phase 4", P0: remove "transfer editing (opus, LedgerDO)". In P1: add "link/unlink transactions as a transfer (opus, LedgerDO)".

PARITY.md is the source for statuses and priorities. The roadmap repeats only the P0 and P1 lists, and they must match.

## Acceptance

- [ ] Branch `feat/transfer-edit` from `origin/staging`; PR into `staging`; seven commits as listed.
- [ ] `PATCH /transfers/:transferId` changes both legs and every affected account balance in one `db.batch` behind `withCasSet` (up to 4 accounts), through `LedgerDO`. Trashed gives 422, unknown gives 404.
- [ ] The rules table holds: same-currency mirror, both amounts needed for a cross-currency amount change (422), kept amounts rounded half-up to the new currency's decimals, the expense and income roles kept.
- [ ] The ref is computed inside the DO for create and edit, is the same on both legs, and is recomputed only when the source amount, currency or day changes (or taken from the body).
- [ ] Every touched account's `balances` history is rebuilt, and `checkInvariant` is ok in every new ledger test.
- [ ] `DELETE /transfers/:transferId` removes both legs only when both are trashed (409 otherwise, 404 when unknown). No balance moves.
- [ ] `GET /transfers/:transferId` returns a `TransferDto`.
- [ ] `updateTransferBody` and `UpdateTransferBody` and `TransferDto` live in `@mt/shared`, and the route uses that schema.
- [ ] Ledger, API, DO, web unit and e2e tests from "Tests" exist and pass, including the concurrent-edit CAS tests (a), (b) and (c).
- [ ] UI: legs have Edit; the trash has "Delete permanently" with a confirmation; shadcn components and semantic tokens only; no new raw colours or `dark:` (verifier grep).
- [ ] Money: big.js only, no floats, TEXT decimals in and out.
- [ ] PARITY.md and the roadmap are edited as above and agree: legend statuses only, section 5 summary `In progress | P1`. The ledger README is no longer stale.
- [ ] `pnpm format:check && pnpm typecheck && pnpm test` and `pnpm -F @mt/web e2e` are green.

## Open questions, answered by the owner

1. **Ref when one leg is in the base currency.** Upstream (test 192) uses that leg's own amount as the ref. We use the source amount at the day's rate, mirrored on both legs.
   **Answer:** keep our source-leg ref model (one ref, the same on both legs). Record the divergence from upstream test 192 in PARITY.md.
2. **Moving a leg to another currency without a new amount.** Upstream keeps the number and rounds it. Our plain-transaction move asks for the amount (422).
   **Answer:** follow upstream: keep the number and round it half-up to the new currency's decimals.
3. **Cross currency, only one amount sent.** Upstream accepts the received amount alone (`destinationAmount`).
   **Answer:** 422 unless both amounts are sent.
4. **Rounding entered amounts to currency decimals, and half-even for ref amounts.** Both are missing today for every write.
   **Answer:** out of scope, a separate PR. `computeRefAmount` rounding does not change here.
5. **"Delete permanently" in the row menu for every trashed row, or only for transfers.**
   **Answer:** transfers only.
