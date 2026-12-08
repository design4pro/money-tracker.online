# Occurrences are derived from the schedule and their payments, with no occurrences table

Status: accepted (2026-12-07). Grill: `docs/plans/p1-parity-batch.grill.md` (round 1 Q8).

A **recurring payment** (`GLOSSARY.md`) stores its schedule and one cursor, `recurring_payments.next_date`: the next
**occurrence** that has not been recorded, matched or skipped. Occurrences themselves are not stored.

- An occurrence's day comes from the schedule (`occurrenceAt` in `@mt/shared`), never from a row.
- Its **payment** is the transaction that carries the rule's id and the occurrence's day in
  `transactions.recurring_id` and `transactions.occurrence_date`, whether the transaction was recorded from the
  occurrence or matched to it. The unique index `transactions_occurrence_idx` on the pair keeps one transaction per
  occurrence; a transaction has one pair, so it pays at most one occurrence.
- Matching an existing transaction sets the pair on it and changes nothing else.
- An occurrence before the cursor that no transaction pays counts as skipped. Skipping moves the cursor and writes
  nothing else.
- Record, match and skip write the transaction and the cursor inside the user's `LedgerDO` (ADR-0001), so they are
  ordered against auto-record, which already runs there.

## Why

The pair and its unique index already exist and already guard auto-record against recording an occurrence twice. A
table would hold a second copy of what the transaction and the cursor already say, and every write path would have to
keep the copies in step. Upstream keeps the table mainly for things this batch leaves out: notes on an occurrence, an
occurrence paid with no transaction, and automatic matching.

## Considered options

- **An occurrences table, as upstream has** (`SubscriptionPeriods`: due date, status upcoming, overdue, paid or
  skipped, transaction id, notes). Rejected: it needs a D1 migration, a backfill for every existing rule, and a rewrite
  of record, skip and auto-record to keep the table and the cursor in step, for features not in scope.
- **A separate many-to-many link between rules and transactions** (upstream `SubscriptionTransactions`). Rejected: a
  transaction pays one occurrence, which the pair on the transaction already says.

## Consequences

- No migration: the columns and the index exist.
- A skipped occurrence leaves no trace, so "skipped by the user" and "its payment was unmatched or deleted" read the
  same: an occurrence before the cursor with no payment.
- Notes on an occurrence, or an occurrence paid with no transaction, would need a table. Adding one later means a
  migration and a backfill from the pairs on transactions and the cursor; the pairs stay the source of payments.
- Listing a rule's occurrences means computing days from the schedule and joining the transactions that carry the
  rule's id.
- `recurring_id` has no foreign key, so deleting a recurring payment clears the pair on its transactions in the same
  `LedgerDO` write and keeps the transactions.
- A trashed transaction keeps its pair, and the unique index counts it. A trashed payment does not pay its occurrence;
  recording or matching that occurrence clears the trashed transaction's pair first.
- Moving the end date before a paid occurrence is refused. Trashed transactions whose occurrence falls after a new end
  date lose their pair in the same `LedgerDO` write, so restoring one cannot bring back a payment outside the schedule.
- Moving an ended rule's end date later, or clearing it, sets the cursor to the first occurrence from today (UTC) that is
  after the old end date and has no payment, or leaves it unset if that falls after the new end date. The cursor has
  passed every occurrence up to the old end date, so none of those is offered again, not even a skipped one still ahead.
  The days between the old end date and the new cursor are not recorded; they read as not paid and can be recorded or
  matched by hand.
