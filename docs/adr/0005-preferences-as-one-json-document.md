# Preferences are one JSON document per user, written key by key outside the ledger

Status: accepted. Grill: `docs/plans/user-preferences.grill.md`.

A user's choices fall into three groups, and each has its own home:

- **Settings** change what a figure means (base currency, own funds in statistics, the currencies the user works
  with). They stay typed columns and tables beside `user_settings`, each with its own endpoint.
- **Preferences** change only how the app looks or what it shows (watched categories, later the dashboard layout and
  FIRE inputs) and are the same on every device. They live in one column, `user_settings.preferences`, a JSON object
  stored as `TEXT NOT NULL DEFAULT '{}'`.
- **Per-browser state** (Hide amounts, sidebar and group open state, Hide zero balances, later the theme) stays in the
  browser, so the server renders the same first paint without a read.

The document is read and written as a whole of top-level keys:

- `PATCH /settings/preferences` replaces each top-level key it is sent, whole; `null` removes the key so it reads as
  its default; keys not sent are untouched; concurrent writes to different keys both land, and the last write to one
  key wins. The response is the full document with defaults filled in.
- A write is one D1 upsert: `json_set` for each key sent with a value and `json_remove` for each key sent as `null`,
  applied to the stored document, or to `{}` when the stored text is not valid JSON, so one corrupt document heals
  on the next write instead of making every write fail. `RETURNING preferences` goes through the lenient read to
  build the response. No read-modify-write in the Worker, so there is no window for a lost update.
- Writes are strict: an unknown key or a bad value is refused with 422, a body over 16 KB with 413. Reads are lenient
  per key: a stored key that no longer parses reads as its default, and the other keys are kept.
- The stored document is held under 16 KB by the per-key limits, not by a check at write time: a unit test proves the
  largest allowed values of every key together stay under 16 KB.
- Backup exports the document as a JSON object. Restore is lenient: valid keys are kept, invalid ones dropped, and a
  value that is not an object or is over 16 KB is stored as `{}`. A backup is never rejected because of its
  preferences, and the backup version does not change.
- There is no version number. Keys are only ever added; a key whose meaning changes gets a new name.
- A read never creates a row. A user without a row, or without a key, reads the defaults.
- Ids inside a preference (such as category ids) are not cleaned up when their target is deleted; whoever reads them
  drops the ones that no longer exist.
- Preferences are written straight to D1, not through `LedgerDO` (ADR-0001): they do
  not touch balances, so they need neither the ledger's ordering nor its guards. `LedgerDO`'s own upsert on
  `user_settings` sets only `base_currency_code`, so the two never overwrite each other.

## Considered options

- **A typed column per preference.** Rejected: every new widget option would need a migration, and the dashboard
  layout is a nested list that a column cannot hold without a JSON value anyway.
- **A key-value table (`user_id`, `key`, `value`).** Rejected: it gives per-key writes for free but a read becomes a
  multi-row assembly, and it adds a table to backup, restore and account deletion for no gain over a JSON column
  written key by key.
- **Upstream's single deep-merged JSONB `settings`.** Rejected: deep merge makes "reset this nested value" and
  "remove an array item" ambiguous, and upstream mixes figure-changing settings into the same blob. Here only
  top-level keys merge, and settings stay typed.
- **Read-modify-write in the Worker.** Rejected: two concurrent writes to different keys could lose one of them,
  which the per-key promise rules out.
- **Strict restore of preferences.** Rejected: a display-only choice is not worth failing a whole backup restore for.
- **Keep preferences in the browser.** Rejected: watched categories and the dashboard layout are meant to follow the
  user to every device.

## Consequences

- Moving a preference out of the document later (into a typed column) needs a data migration, which is why only
  display-only choices go in.
- Each key carries its own size limit, and the whole document stays under 16 KB.
- A setting that starts to change figures does not belong in the document, even if it is a small flag.
