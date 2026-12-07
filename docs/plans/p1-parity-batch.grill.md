# Grill: P1 parity batch

Slug: `p1-parity-batch`. Branch: `feat/p1-parity-batch`.
Source: `docs/plans/moneymatter-gap-roadmap.md` Phase 4, `docs/cloudflare-port/PARITY.md` sections 5 and 9.
Out of scope: P0 (done), Google/GitHub OAuth (needs only the owner's keys), every P2/P3 item (recurring types,
transfer recommendations, candidate detection, reminders, variable amounts).

## Items

1. Link two existing transactions as a transfer, and unlink a transfer (PARITY 5, P1/M).
2. Recurring payment occurrences with their payment, and matching an existing transaction to an occurrence
   (PARITY 9, P1/M).

## Settled by the code and upstream (no question needed)

### Item 1: link and unlink as a transfer

- Upstream `PUT /transactions/link` takes `ids: [baseId, oppositeId][]` (a batch) and
  `PUT /transactions/unlink` takes `transferIds[]`
  (`legacy/moneymatter/packages/backend/src/services/transactions/transactions-linking/link-transactions.ts`,
  `unlink-transfer-transactions.ts`). Link refuses: the same transaction twice, two of the same type, the same account,
  a transaction already in a transfer, a planned one, one with splits, a loan payment leg or a loan account. It allows
  any two currencies, any two amounts, any two dates and does not look at the trash. It only stamps a new `transferId`
  and `transferNature = common_transfer`; amounts, dates, notes, categories, ref amounts stay as they were. Unlink
  clears `transferId` and the nature on every leg, for any transfer (created or linked) except a loan payment.
- Our transfer legs: `transferId` set, `transferNature = 'transfer_between_user_accounts'`, no category, one `time`,
  one `note` and one `refAmount` on both legs (`packages/ledger/src/transfers.ts`). `PATCH /transfers/:transferId`
  writes one time, one note and one ref amount to both legs; `readTransferDto` reports the source (expense) leg's
  time and note.
- Statistics leave transfers out by `transferId IS NULL` (`apps/api/src/lib/stats.ts`), so a leg's category is ignored
  while it is a leg. `updateTransaction` refuses a leg ("transfer legs must be changed through their transfer"); bulk
  update skips legs; splits refuse transfers (`routes/splits.ts`). Labels (tags) may sit on legs.
- Base currency revalue prices an income leg from the source leg's amount at the income row's own day
  (`apps/api/src/lib/revalue.ts`), so a linked pair whose ref amounts disagree with that rule would be rewritten by the
  next base currency change.
- A link that changes a ref amount moves an account's base-currency balance, so it is a ledger write through
  `LedgerDO` with the CAS helpers (ADR-0001). No D1 migration: `transfer_id` and `transfer_nature` exist.
- The transactions list has ticked-row bulk actions (`apps/web/src/components/bulk-actions.tsx`).

### Item 2: occurrences

- Ours today (`apps/api/src/lib/recurring.ts`, `routes/recurring.ts`): no table of occurrences. A rule holds a cursor,
  `nextDate`. `record` creates a real transaction carrying `recurringId` and `occurrenceDate` (unique index
  `transactions_occurrence_idx`, so one transaction per occurrence) and moves the cursor; `skip` moves the cursor and
  leaves no trace. Auto-record runs inside `LedgerDO` (`recordRecurring`) so it serialises with other writes.
- Upstream (`services/subscriptions/`): a `SubscriptionPeriods` table (`dueDate`, status
  `upcoming | overdue | paid | skipped`, `paidAt`, `transactionId`, `transactionAutoCreated`, `notes`) plus a separate
  `SubscriptionTransactions` many-to-many link (the subscription's transaction history, with `matchSource`).
  `mark-period-paid` has three modes: create a transaction, link an existing one (refuses planned, refuses one already
  backing a period, stamps the subscription's payee and tags), or mark paid with no transaction. `skip-period`,
  `unlink` (period stops pointing at the transaction), `revert` (reopens a paid or skipped period, deletes the
  transaction only when the app created it). A rule match settles the nearest open period within half the interval
  (`period-match-window.ts`); a linked plan settles its period when confirmed.

## Decisions

None yet.

## Rounds asked

- Round 1 (2026-12-07): Q1-Q11 below.

## Open frontier (round 1)

1. Which pairs can be linked as a transfer.
2. What a linked pair keeps (dates, notes, categories, payees, tags).
3. Ref amounts of a linked pair and after unlink.
4. Which transfers can be unlinked, and what they become.
5. API shape for link and unlink.
6. Where link and unlink live in the UI.
7. "Occurrence" as the canonical term, not "period".
8. How occurrences and their payments are stored (no table vs an occurrences table). ADR when settled.
9. Which transactions can pay an occurrence.
10. Whether matching changes the matched transaction.
11. What stays out of this batch for occurrences.

Waiting on round 1 (next round): which occurrences can be matched, unmatching and what the occurrence becomes, a
trashed or permanently deleted paying transaction, recording a past occurrence, the occurrences UI and how far back it
lists.
