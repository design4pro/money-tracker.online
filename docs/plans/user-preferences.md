# User preferences (roadmap 2.6)

| Branch                  | Cut from         | PR into   | Decisions                                                                                             |
| ----------------------- | ---------------- | --------- | ----------------------------------------------------------------------------------------------------- |
| `feat/user-preferences` | `origin/develop` | `develop` | `docs/plans/user-preferences.grill.md` (1 to 20), `docs/adr/0005-preferences-as-one-json-document.md` |

## Goal

The user chooses which categories the dashboard's **Categories watchlist** follows, and the choice follows them to
every device. The widget header gets a "Choose categories" action: a dialog with a checkbox tree of the user's
categories, at most 20 ticked, Save and Cancel, and "Reset to top categories" to go back to the server's top 5. Under
it ships the general home for **Preferences** (GLOSSARY "Settings and preferences"): one JSON document per user in
`user_settings.preferences`, read with defaults and written key by key, that later keys (dashboard layout in 2.7, FIRE
in 2.8) join without a migration.

Nothing existing moves: the base currency, the credit-limit setting and the user's currencies stay typed and keep
their endpoints; Hide amounts and the sidebar state stay in the `mt_sidebar` cookie. Preferences are written straight
to D1, never through `LedgerDO`; they hold no money.

## Steps (one commit each)

1. **Column and migration.** `packages/db/src/schema/user-settings.ts`: add
   `preferences: text('preferences').notNull().default('{}')`, documented as the user's preferences (ADR-0005).
   `pnpm -F @mt/db generate` writes `packages/db/migrations/0012_*.sql` (one `ALTER TABLE ... ADD preferences text
   DEFAULT '{}' NOT NULL`, plus the `meta` snapshot). `LedgerDO`'s upsert sets only `base_currency_code`, so it is
   untouched.

2. **Shared schema.** New `packages/shared/src/preferences.ts`, exported as `@mt/shared/preferences` (zod stays out of
   the package index, as with `@mt/shared/category-spending`):
   - `PREFERENCES_MAX_BYTES = 16 * 1024` and `jsonBytes(value)` (UTF-8 length of `JSON.stringify`).
   - `watchedCategoryIds`: array of 1 to `MAX_WATCHED_CATEGORIES` (20, moved here from `category-spending.ts`) unique
     non-empty strings of at most 64 characters, order kept; empty or duplicate refused.
   - `PREFERENCE_KEYS` (a record key to zod schema) is the single list every function below walks.
   - `preferencesPatch`: strict object, each key optional and nullable (`null` resets); unknown key refused.
   - `PreferencesDto` = every key with its default; `PREFERENCE_DEFAULTS = { watchedCategoryIds: null }` (`null` means
     the server's top 5).
   - `cleanPreferences(value: unknown): Record<string, unknown>`: keeps each known key whose value parses, drops the
     rest; `{}` when the value is not a plain object or is over `PREFERENCES_MAX_BYTES`.
   - `readPreferences(stored: string | null | undefined): PreferencesDto`: `JSON.parse` in a `try`, then
     `cleanPreferences`, then defaults. Never throws.

3. **`GET` and `PATCH /settings/preferences`.** New `apps/api/src/lib/preferences.ts` and
   `apps/api/src/routes/preferences.ts`, mounted in `apps/api/src/app.ts` behind `requireSession` like the other
   settings routes.
   - `GET` selects `user_settings.preferences` for the user and answers `readPreferences(row?.preferences)`. No row is
     created, no category is queried; stale ids come back as stored (decision 20).
   - `PATCH`: `bodyLimit` from `hono/body-limit` with `maxSize: PREFERENCES_MAX_BYTES` answers 413
     `{ error: 'payload_too_large' }` before parsing; then `validate('json', preferencesPatch)` answers 422. An empty
     body writes nothing and answers the current preferences. Otherwise one statement, built with drizzle's `sql`:
     `INSERT INTO user_settings (user_id, preferences) VALUES (?, <expr over '{}'>) ON CONFLICT(user_id) DO UPDATE SET
     preferences = <expr over CASE WHEN json_valid(preferences) THEN preferences ELSE '{}' END> RETURNING preferences`,
     where `<expr>` is `json_remove(json_set(doc, '$.k', json(?), ...), '$.r', ...)`: `json_set` for keys sent with a
     value (bound as `JSON.stringify(value)` and wrapped in `json()` so arrays stay arrays), `json_remove` for keys
     sent as `null`; a call with no pairs is left out. Key paths come from `PREFERENCE_KEYS`, never from the request.
     The response is `readPreferences(returned)`.

4. **Watchlist reads the preference.** `apps/api/src/routes/spending-by-category.ts`: the monthly handler selects
   `baseCurrencyCode` and `preferences` in one `user_settings` query; `chosen = readPreferences(...).watchedCategoryIds
   ?.filter(known)`. A non-empty `chosen` gives `selection: 'chosen'` in the stored order; otherwise `topRoots(..., 5)`
   with `selection: 'top'` (so all-deleted falls back to the top 5). `packages/shared/src/category-spending.ts`: drop
   `categoryIds` and `parseCategoryIds` from `categoryMonthlyQuery` and fix the `CategoryMonthlyDto` comments
   (`chosen` = the user's watched categories that still exist). `apps/web/src/server/api.ts`: drop `categoryIds` from
   `getCategoryMonthlyFn`. Update the comment in the dashboard loader and the widget's doc comment.

5. **Backup and restore.** `apps/api/src/lib/user-data.ts`: export `settings.preferences` as an object,
   `cleanPreferences(JSON.parse)` with `{}` when the stored text does not parse. `apps/api/src/lib/restore.ts`
   (`parseBackup`): when `settings` is present, replace its `preferences` with
   `JSON.stringify(cleanPreferences(settings.preferences))` if the key exists, so a bad value never throws
   `InvalidBackupError`; a backup without the key gets the column default. `BACKUP_VERSION` stays 1; ids are not
   remapped. The insert still runs inside `LedgerDO.restoreBackup` as today.

6. **Picker in the web.**
   - `apps/web/src/lib/watchlist-picker.ts` (pure): `pickerTree(categories, watchedIds)` returns the unarchived,
     non-`internal` categories in `orderTree` order plus any watched id the tree would not offer (archived or
     internal) kept in place and ticked; `toggle(ticked, id)` refuses a 21st; `inTreeOrder(ticked, tree)`;
     `canSave(opening, ticked)` is true only when the sets differ and `ticked` is not empty.
   - `apps/web/src/components/dashboard/categories-watchlist-picker.tsx`: shadcn `Dialog` + `Checkbox` (both already in
     `components/ui`), opened by a "Choose categories" button in the widget's `action` beside `WidgetLink`. Opening
     ticks = `monthly.categories[].categoryId`. Save sends `PATCH /api/settings/preferences { watchedCategoryIds }`
     through `apiSend`; "Reset to top categories" shows only when `selection === 'chosen'` and sends
     `{ watchedCategoryIds: null }`. On success the dialog closes and `router.invalidate()` reloads the dashboard; on
     error the dialog stays open, the ticks are kept and `toast.error(...)` shows. The counter ("n of 20") and the
     disabled reason are visible text, not colour only.
   - Mount `<Toaster />` from `~/components/ui/sonner` once in `apps/web/src/routes/__root.tsx` (it is not mounted
     today).
   - Strings in `en`. The designer agent polishes the dialog on this branch before the PR (decision 17).

7. **Docs.** `docs/cloudflare-port/PARITY.md`: "User preferences" rows (lines 48, 82) to "In progress" (watched
   categories done, layout and FIRE in 2.7, 2.8); watchlist row 234 drops "waits for preferences".
   `docs/plans/moneymatter-gap-roadmap.md` item 6: `GET/PATCH /settings/preferences` (not `PUT`).

## Test seams

- **HTTP API** through `fetchWorker` / `signUp` (`apps/api/test/helpers.ts`): the main seam. It covers the route, the
  D1 SQL, `json_valid` healing, 413/422 and the watchlist end to end.
- **`@mt/shared/preferences`** pure functions: limits and leniency without D1.
- **`LedgerDO.restoreBackup`** RPC (existing restore tests in `apps/api/test/ledger-do.test.ts`) and `parseBackup`.
- **Playwright** on `/dashboard` for the picker, with `apps/web/test` unit tests for the pure picker helpers.

## Tests

1. `packages/db/test/schema.test.ts`: migrations apply locally; a `user_settings` row inserted without `preferences`
   reads `'{}'`. Run `pnpm -F @mt/db test`.
2. `packages/shared/test/preferences.test.ts`: patch accepts 1 and 20 ids, `null`; refuses `[]`, 21 ids, duplicates,
   `''`, a 65-character id, an unknown key. `readPreferences` gives defaults for `null`, `''`, `'not json'`, `'[]'`,
   and keeps a valid key beside an invalid one. `cleanPreferences` returns `{}` for a string, an array, and an object
   over 16 KB. **Worst case:** an object with every key in `PREFERENCE_KEYS` at its largest allowed value (20 ids of 64
   characters, multi-byte characters included) is under `PREFERENCES_MAX_BYTES`; the test builds the value per key so a
   new key must add its own worst case.
3. `apps/api/test/preferences.test.ts`: `GET` without a row answers defaults and creates no row; `PATCH` stores and
   answers the full document; a `PATCH` with `{}` leaves `watchedCategoryIds` untouched and creates no row; `null` resets to the default; 422 for `[]`, 21 ids, unknown key, non-JSON;
   413 for a 17 KB body; a stored `'not json'` (set through `env.DB`) reads as defaults and the next `PATCH` heals it;
   Bob's `GET` never sees Alice's ids and his `PATCH` does not touch her row; both paths join the 401 list in `api.test.ts` ("authentication"); the row's
   `base_currency_code` and `include_credit_limit_in_stats` survive a `PATCH`, and a base currency change keeps the
   preferences.
4. `apps/api/test/spending-by-category.test.ts`: replace the `categoryIds` query cases with `PATCH` preferences: chosen
   ids in stored order with `selection: 'chosen'`; parent and child both chosen keep the 2.5 roll-up; a deleted or
   foreign id is dropped; all chosen ids deleted gives the top 5 with `selection: 'top'`; a `categoryIds` query
   parameter is ignored.
5. Backup: `apps/api/test/api.test.ts` export has `data.settings.preferences` as an object; `ledger-do.test.ts` restore
   keeps a valid `watchedCategoryIds`, drops an invalid key and keeps the valid one, stores `'{}'` for a string, an
   array and an oversized object, and a backup without the key restores to `'{}'`; none of them returns
   `invalid_backup`.
6. `apps/web/test/watchlist-picker.test.ts`: tree order and filtering, archived/internal watched ids kept and ticked,
   21st tick refused, `canSave` false for unchanged and for empty, true after a change.
7. `apps/web/e2e/watchlist-picker.spec.ts` (fresh user per test via `signUpByApi`, seeded like
   `category-spending.spec.ts`, which uses a shared read-only user and must not be reused for writes): opening shows
   the top categories ticked and Save disabled; unticking all keeps Save disabled; choosing two categories and saving
   closes the dialog and the widget lists them under "Watched categories" after the reload and on a new page load;
   Reset appears only then and brings back "Top categories"; a 500 on the `PATCH` (`page.route`) shows the toast and
   keeps the dialog open with its ticks; with Hide amounts on, the picker still works and the widget's amounts stay
   hidden; axe has no violations with the dialog open. Run through the `dev-port` skill.

Before the PR: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus the e2e above.

## Out of scope

Dashboard layout (2.7) and FIRE (2.8) keys; reordering watched categories; moving any setting or cookie state into
preferences; a settings page for preferences; reading `GET /settings/preferences` from the web (decision 19).
