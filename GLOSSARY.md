# Glossary

Terms used across the code, tests and docs of money-tracker.online.

- **Ledger**: the set of a user's accounts, transactions and the balances derived from them. Every write to it
  goes through that user's `LedgerDO`.
- **LedgerDO**: the per-user Durable Object (addressed by name = user id) that serializes all ledger writes, so the
  compare-and-set on `accounts.version` never loses in practice. Pricing in the base currency happens inside its queue.
- **Transaction**: one income or expense row on one account, with an unsigned `amount` in the account's currency
  and a `refAmount` in the base currency. Planned and trashed rows do not move balances.
- **Transfer**: two linked transactions (legs), one per account, created, changed and trashed together. A leg is
  never edited on its own and cannot be split.
- **Base currency**: the currency a user reports in (`user_settings.baseCurrencyCode`). Every account keeps a mirror
  of its values in it.
- **Ref amount**: a transaction amount expressed in the base currency, priced at the rate of the transaction's day.
- **Revalue**: re-expressing every account and transaction in the current base currency after the base currency
  changed.
- **Payee**: who got or gave the money; a named record per user, referenced by `transactions.payee_id`, with optional
  aliases.
- **Tag**: a user-defined label; a transaction carries any number of them (`transaction_tags`).
- **Import batch**: the record of one CSV import (`import_batches` with a link per created transaction), written in the
  same atomic batch as the rows so the whole import can be undone together.
- **Split**: one part of a transaction divided across categories; the splits of a transaction add up to its amount.
