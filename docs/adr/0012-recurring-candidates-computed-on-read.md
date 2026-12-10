# Recurring candidates are computed on read; only the user's answers are stored

Status: accepted (2026-12-10). Spec: #298 (owner decision O4).

A **candidate** (`GLOSSARY.md`) is not stored. `GET /api/recurring/candidates` finds the candidates on each request:
one query for the user's qualifying transactions of the last 12 months (at most the 20,000 newest), the user's
recurring payments and resolutions, then the pure detection module in `@mt/shared`. There is no cron and no cache.

What is stored is the user's answer, in `recurring_candidate_resolutions` (`user_id`, `signature`, `resolution`
`dismissed` or `accepted`, `resolved_at`; primary key `user_id`, `signature`). The signature is made of the normalised
note, the account, the currency and the type, so a new matching transaction does not bring an answered candidate back.

- The table has no foreign keys to transactions or recurring payments: an answer outlives both.
- Dismissing and accepting are plain D1 writes, not ledger writes (ADR-0001): they touch no transaction, balance or
  cursor. Accepting is stored in the same D1 batch that creates the recurring payment.
- Answered candidates, and those named like a recurring payment on the same account and type, are left out before the
  detection module cuts its list, so they take no place in it.

## Why

A candidate follows from the transactions, which change with every edit and import. Computing it on read keeps it right
with nothing to refresh or clean up, and the bound on the input keeps one request within the Worker's CPU limit.

## Considered options

- **A stored candidates table refreshed by a monthly cron, with a one-hour cache (upstream).** Rejected: it needs a Cron
  entry, a loop over users and the removal of stale rows, and shows suggestions up to a month old.
- **The answers in the preferences document (ADR-0005).** Rejected: they grow without bound.

## Consequences

- Every read costs one pass over up to 20,000 transactions.
- A transaction note that normalises differently, or the same payment moved to another account, makes a new signature,
  so it can be suggested again.
- The table is user data without a foreign key to the user, so account deletion, backup, restore and the sample ledger
  reset have to name it.
- There is no way to take a dismissal back.
