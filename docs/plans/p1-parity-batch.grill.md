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

- Found for round 2: `recurring_id` has no foreign key, so deleting a rule (`DELETE /recurring/:id`, a plain D1
  delete outside `LedgerDO`) leaves the pair on its transactions. A trashed transaction keeps the pair, so the unique
  index still blocks another payment for that occurrence until the trashed row is cleared or purged; the trash is
  purged after 30 days (`TRASH_RETENTION_DAYS`) or by a permanent delete. `recordOccurrences` treats a duplicate as
  "already recorded" and moves the cursor on, so with `limit: 1` ("Record" by hand) a duplicate at the cursor makes
  it record the occurrence after. `TransactionDto` does not carry `recurringId` or `occurrenceDate`. The recurring
  page has row actions per rule (record, skip, edit, pause, delete) and an "Upcoming" table from the cursor forward.

- Found for round 3: ADR-0008 says skip runs inside `LedgerDO`, but `POST /recurring/:id/skip` is a plain D1 update
  guarded by the cursor it read. `PATCH /transactions/:id` accepts `type`, so a payment's type can be flipped. `PATCH
  /recurring/:id` accepts an `endDate` before occurrences that already have payments. `GET /transactions` already
  filters by `accountId`, `type`, `isPlanned`, `from`/`to` and `q` (note substring), newest first, 50 a page with a
  cursor. Errors map by name: `NotFoundError` 404, `ValidationError` 422, `ConflictError` and `ConcurrencyError` 409;
  editing a trashed transfer is a `ValidationError`. Recording with no stored rate on or before the day throws a
  `ValidationError` whose message ends "send refAmount". `RECURRING_STATUSES` is `active | paused`; `record` by hand
  does not check the status.

## Decisions

Round 1 answers: the user answered "accept all" for Q1-Q5, Q8 and Q9; Q6, Q7, Q10 and Q11 were auto-accepted.

1. **Which pairs can be linked (Q1).** One expense and one income on two different accounts, both real (not planned,
   not trashed), neither already a transfer leg, neither split. Currencies, amounts and dates may differ, with no limit
   on days apart. A transaction recorded from a recurring payment can be linked and stays that occurrence's payment.
2. **What a linked pair keeps (Q2).** Each transaction keeps its own date, note, category, payee and tags; the legs of
   a transfer may have different dates. The transfer shows the source leg's date and note, and saving a date or note
   in the transfer edit dialog writes it to both legs, as today. A leg's category has no effect while it is a leg and
   counts again after an unlink. Glossary: Transfer, Leg, Link.
3. **Ref amounts (Q3).** Linking sets the income leg's ref amount by the transfer rule: the source leg's amount at the
   rate of the income leg's own day. Unlinking re-prices the income leg from its own amount at its own day. With no
   rate for that day the current value stays, as in a base currency change. A ledger write through `LedgerDO`.
4. **Which transfers can be unlinked (Q4).** Any transfer not in the trash, created or linked. Each half keeps its
   amount, date and note; a created transfer's halves come back uncategorised. A trashed transfer must be restored
   first. Glossary: Unlink.
5. **API (Q5).** `POST /transfers/link { expenseId, incomeId }` answers with the transfer; `POST
   /transfers/:transferId/unlink` answers with both transactions. One pair per call, no batch, both in `LedgerDO`.
6. **UI (Q6, auto-accepted).** "Link as transfer" in the transactions bulk bar when exactly two rows are ticked,
   disabled with a short reason when the pair breaks a Q1 rule. "Unlink" in the transfer's row actions and the
   transfer edit dialog, behind a confirmation. No suggestion picker (P2 "transfer recommendations").
7. **Term (Q7, auto-accepted).** "Occurrence" in the glossary, the API and the UI; "period" is avoided.
8. **Storage (Q8).** No occurrences table. The payment carries the rule's id and the occurrence's day
   (`recurring_id`, `occurrence_date`), whether recorded or matched; a past occurrence with no payment counts as
   skipped. ADR-0008.
9. **Which transactions can pay an occurrence (Q9).** Real (not planned, not trashed), of the recurring payment's type,
   not already paying another occurrence. Any account, amount and date; a transfer leg may pay one. The picker starts
   on the recurring payment's account.
10. **Matching leaves the transaction unchanged (Q10, auto-accepted).** Only which occurrence it pays changes; amount,
    date, category, note, payee and tags stay. Glossary: Match, Payment (of an occurrence).
11. **Out of this batch (Q11, auto-accepted).** Automatic matching rules, an occurrence paid with no transaction, notes
    on an occurrence, and an "undo payment" that deletes a recorded transaction (trashing it does that). Only manual
    matching ships.

Round 2 answers: the user answered "accept all" for Q1-Q6 and Q8; Q7 was auto-accepted.

12. **Which occurrences can be matched (Q1).** Any earlier occurrence with no payment, and the next one; matching the
    next one moves the cursor to the one after, as recording does. An occurrence after the next one cannot be matched.
13. **Recording an earlier occurrence (Q2).** "Record" works on any earlier occurrence with no payment: the transaction
    is dated on the occurrence's day, carries the recurring payment's amount and is valued at that day's rate, as
    automatic recording does. The cursor does not move.
14. **Unmatching (Q3).** Unmatching keeps the transaction and clears only its mark as the occurrence's payment, whether
    the app recorded it or the user matched it. The cursor does not move back. Matching onto an occurrence that already
    has a payment is refused until that payment is unmatched.
15. **A payment in the trash (Q4).** A trashed payment does not count: its occurrence has no payment. Restoring the
    transaction makes it the payment again, unless another transaction took its place: recording or matching that
    occurrence clears the trashed transaction's mark, so it comes back as an ordinary transaction. A permanently
    deleted payment leaves its occurrence with no payment.
16. **Label (Q5).** Every earlier occurrence with no payment is shown as "Not paid", never "Skipped"; the action keeps
    the name "Skip". Glossary: Occurrence, Skip.
17. **Deleting a recurring payment (Q6).** Its transactions are kept and their marks cleared in the same `LedgerDO`
    write; the confirmation says "Its N recorded or matched transactions are kept."
18. **Occurrences dialog (Q7, auto-accepted).** An "Occurrences" row action per recurring payment opens a dialog listing
    occurrences newest first, from the next one back to the start date, 24 at a time with "Show more". Each row shows
    the day, the status ("Paid", "Not paid", "Due" or "Overdue") and, for a paid one, the payment's date, account and
    amount. Served by `GET /recurring/:id/occurrences?before=<day>&limit=24`, which computes the days from the schedule
    and attaches the payments.
19. **A transaction shows the occurrence it pays (Q8).** `TransactionDto` gains `recurringId` and `occurrenceDate`; the
    transactions list shows a labelled "Recurring" marker with the recurring payment's name and the occurrence's day
    (icon and text, not colour alone). Matching starts only from the occurrence side in this batch.

Round 3 answers: the user answered "accept all" for Q1-Q4 and Q8-Q11; Q5, Q6, Q7 and Q12 were auto-accepted.

20. **Occurrence endpoints (Q1).** `POST /recurring/:id/occurrences/:day/record`, `POST
    /recurring/:id/occurrences/:day/match { transactionId }` and `POST /recurring/:id/occurrences/:day/unmatch`. Each
    of the three answers `{ occurrence, recurringPayment }`, since the cursor may have moved. Record and match accept
    the next occurrence or an earlier one that is not paid. `POST /recurring/:id/record` and `POST /recurring/:id/skip`
    stay as they are for the next occurrence. All three run inside `LedgerDO`.
21. **Occurrence errors (Q2).** 404 (`NotFoundError`): an unknown recurring payment or transaction, or one that is not
    the user's, or a `:day` that is not an occurrence (off the schedule, before the start date, after the end date). 409
    (`ConflictError`): an occurrence after the next one; record or match on an occurrence that already has a payment;
    unmatch on an occurrence with no payment; a transaction that already pays another occurrence. 422
    (`ValidationError`): a transaction that is planned, trashed or of the other type; a record that finds no exchange
    rate on or before the day, where for these endpoints the message drops the "send refAmount" ending. The existing
    409 `{ error: 'nothing_to_record' }` on `POST /recurring/:id/record` and `POST /recurring/:id/skip` stays.
22. **Link and unlink errors (Q3).** 404 for an unknown transaction or transfer. 422 for a pair that breaks a decision 1
    rule (same account, not one expense and one income, planned, trashed, split) and for unlinking a trashed transfer,
    as editing one is today. 409 (`ConflictError`) when either transaction is already a leg; 409 (`ConcurrencyError`)
    when a CAS check fails.
23. **Skip runs inside `LedgerDO` (Q4).** `POST /recurring/:id/skip` moves into `LedgerDO`, as ADR-0008 says, so it is
    ordered against record, match and auto-record.
24. **Paused or ended recurring payments (Q5, auto-accepted).** The status gates only automatic recording: record,
    match, unmatch and skip by hand work on a paused recurring payment. An ended one has no occurrence after its end
    date, so only its earlier occurrences can be recorded, matched or unmatched. It cannot be skipped, and its
    Occurrences dialog starts at the last occurrence on or before the end date.
25. **Row actions in the occurrences dialog (Q6, auto-accepted).** A "Not paid", "Due" or "Overdue" row offers "Record"
    and "Match"; the next occurrence also offers "Skip". A "Paid" row offers "Unmatch", with no confirmation (matching
    again undoes it). Occurrences after the next one are not listed.
26. **Transaction picker (Q7, auto-accepted).** A dialog over `GET /transactions` with `type` set to the recurring
    payment's type and `isPlanned=false` (the trash is already hidden), newest first, 50 a page with "Show more". The
    user can change the account (starting on the recurring payment's), the date range and the note search (`q`).
27. **Picker window (Q8).** The default date range is a fixed 14 days before through 14 days after the occurrence's
    day, whatever the schedule's interval; the user can edit it.
28. **Transactions that already pay an occurrence (Q9).** Listed in the picker but disabled, with the recurring
    payment's name and the occurrence's day as the reason (from the decision 19 fields).
29. **Changing a payment's type (Q10).** `PATCH /transactions/:id` and bulk update refuse a type change on a transaction
    that pays an occurrence with 422 (`ValidationError`), "unmatch it from its recurring payment first"; other fields
    stay editable.
30. **End date before a paid occurrence (Q11).** `PATCH /recurring/:id` refuses an end date that would leave paid
    occurrences after it, with 409 (`ConflictError`), "N occurrences after this date have payments; unmatch them
    first". Occurrences after the new end date that are not paid simply disappear.
31. **Delete confirmation count (Q12, auto-accepted).** `RecurringPaymentDto` gains `paymentCount`: the transactions
    not in the trash that carry the recurring payment's id, counted in the list query. Deleting clears the mark on every
    transaction carrying the id, trashed ones included.

Settled while building the Occurrences dialog (#198), auto-accepted:

32. **A paused recurring payment is never overdue.** In the Occurrences dialog its next occurrence shows "Due", also
    once its day has passed, matching the rules table, which labels only active recurring payments "overdue".

## Rejected options

- Upstream's batch link and unlink endpoints (`PUT /transactions/link`, `PUT /transactions/unlink`) (Q5).
- Keeping the income transaction's own ref amount on link (Q3; the next base currency change would rewrite it).
- One date and one note forced onto both legs when linking (Q2).
- Linking planned, trashed or split transactions, or a pair on one account (Q1).
- An occurrences table as upstream's `SubscriptionPeriods`, and a separate rule-transaction link table (Q8, ADR-0008).
- "Period" as the term (Q7).
- Copying the recurring payment's payee and tags onto a matched transaction, as upstream does (Q10).
- A suggestion picker for links (Q6; P2).
- Matching an occurrence after the next one (round 2 Q1; "Record" by hand would then step over it).
- Moving the cursor back on unmatch (round 2 Q3).
- Storing skips so the list can say "Skipped" (round 2 Q5; "Not paid" is true in every case).
- Deleting a recurring payment's transactions with it, or leaving their marks pointing at a deleted rule (round 2 Q6).
- A "match to a recurring payment" action on a transaction row (round 2 Q8; later batch).
- Clearing the occurrence mark silently when a payment's type changes (round 3 Q10).
- Letting the end date fall before a paid occurrence and leaving that payment outside the schedule (round 3 Q11).
- Hiding transactions that already pay an occurrence from the picker (round 3 Q9; the user would not see why).
- Gating manual actions on a paused recurring payment (round 3 Q5).
- Half the schedule's interval either side of the occurrence's day as the picker's default window (upstream's window)
  (round 3 Q8).

## Rounds asked

### Round 1 (2026-12-07)

1. Which pairs can be linked as a transfer.
2. What a linked pair keeps (dates, notes, categories, payees, tags).
3. Ref amounts of a linked pair and after unlink.
4. Which transfers can be unlinked, and what they become.
5. API shape for link and unlink.
6. Where link and unlink live in the UI.
7. "Occurrence" as the canonical term, not "period".
8. How occurrences and their payments are stored.
9. Which transactions can pay an occurrence.
10. Whether matching changes the matched transaction.
11. What stays out of this batch for occurrences.

### Round 2 (2026-12-07)

1. Which occurrences can be matched.
2. Recording an earlier occurrence that has no payment.
3. Unmatching, and matching onto an occurrence that already has a payment.
4. A payment in the trash or permanently deleted.
5. The label for an earlier occurrence with no payment.
6. Deleting a recurring payment that has payments.
7. Where a recurring payment's occurrences are listed, and how far back.
8. Showing on a transaction which occurrence it pays.

### Round 3 (2026-12-07)

1. Endpoints for recording, matching and unmatching a given occurrence.
2. Error statuses for occurrence actions.
3. Error statuses for link and unlink.
4. Skip runs inside `LedgerDO`.
5. Occurrence actions on a paused or ended recurring payment.
6. Actions on each row of the occurrences dialog.
7. The transaction picker's source, filters and order.
8. The picker's default date window.
9. Transactions in the picker that already pay an occurrence.
10. Changing the type of a transaction that pays an occurrence.
11. Moving a recurring payment's end date before a paid occurrence.
12. Where the delete confirmation's count comes from.

### Round 4 (2026-12-07)

Frontier empty: every branch is settled or left to the spec (copy, component layout, test cases). Ready for
`spec-writer`.

## Spec

Published as #189 (label `ready-for-agent`). Gaps settled there as implementation details are listed in its Further
Notes.
