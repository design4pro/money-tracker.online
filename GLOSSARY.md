# money-tracker.online

A personal finance tracker: a user records where their money is and where it goes, in any currency, and sees it in
one currency of their choice.

## Accounts and balances

**Account**:
A place where a user keeps money in one currency, such as a bank account, a wallet or a card, with an initial balance.
_Avoid_: Wallet (as the general term)

**Balance**:
An account's initial balance plus the amounts of all its real transactions.
_Avoid_: Total

**Balance history**:
An account's balance at the end of each day, in the base currency.

**Credit limit**:
The most credit an account, such as a credit card or an overdraft, offers. It is not money the user has.

**Own funds**:
An account's balance minus its credit limit: the part of the balance that is the user's own money, for a user who
records a credit card's balance as the credit still available on it.
_Avoid_: Available credit, net balance

**Net worth**:
The sum of the own funds of the accounts counted in statistics, each at its balance history figure at the end of today
(UTC). A real transaction dated in the future counts from its day, so an account's own balance, which includes it, can
be higher than its share of the net worth.
_Avoid_: Total balance

**Assets** / **Liabilities**:
The two sides of net worth on a day. A loan account is always a liability; any other account counted in statistics is
a liability when its own funds are below 0 that day and an asset otherwise. Assets plus liabilities, which are negative
when money is owed, make up net worth.
_Avoid_: Debt (for liabilities as a whole)

**Ledger**:
Everything that makes up a user's balances: their accounts and transactions, kept consistent as one whole.

## Transactions

**Transaction**:
One income or expense on one account: an amount in the account's currency and a direction.
_Avoid_: Entry, operation, record

**Real transaction**:
A transaction that is neither planned nor trashed; only real transactions move a balance.

**Planned transaction**:
A transaction recorded ahead of time that does not move the balance until the user confirms it.
_Avoid_: Scheduled, pending

**Confirm**:
To turn a planned transaction into a real one once the money has moved; a future date becomes today, a past date is
kept. A real transaction is never made planned again; the API refuses it.

**Trash**:
Where a deleted transaction goes; it stops moving the balance and can be restored.
_Avoid_: Deleted (for a transaction that can still be restored)

**Excluded from statistics**:
A mark on a transaction or an account that keeps it out of statistics and budgets. An excluded transaction still
moves its account's balance.
_Avoid_: Hidden, ignored

**Transfer**:
A move of money between two of the user's accounts, made of two legs that are created, changed and trashed together.
A transfer is neither income nor expense, so it never appears in statistics or budgets. Its income leg is valued in
the base currency at the source leg's amount. A transfer is either created as one, with one date and one note on both
legs, or linked from two existing transactions, whose legs keep their own dates and notes; the transfer shows the
source leg's.

**Leg**:
One of the two transactions of a transfer: the expense on the source account or the income on the target account. A
leg is never edited on its own and cannot be split. A leg keeps its category, payee and tags, but its category has no
effect while it is a leg.

**Link (as a transfer)**:
To make an existing real expense and an existing real income on two different accounts, neither split nor already a
leg, into the two legs of one transfer. Their amounts, currencies and dates may differ.
_Avoid_: Merge, pair (as a verb)

**Transfer suggestion**:
A transaction the app recommends as the other leg of a transfer with a given one: the two can be linked (an expense and an
income) and are close, with base-currency amounts within 10% and dates within 14 days of each other. A suggestion links
nothing until the user does.
_Avoid_: Match (alone), guess

**Dismissed pair**:
An expense and an income the user has said are not a transfer. The app never suggests the one as the other leg of the
other again, until the user undoes it. Both stay ordinary transactions and can still be linked by hand.
_Avoid_: Ignored pair, rejected suggestion

**Unlink (a transfer)**:
To turn a transfer that is not in the trash back into an ordinary expense and an ordinary income, each keeping its
amount, date and note and valued from its own amount again. Any transfer can be unlinked, whether it was created or
linked.
_Avoid_: Split (a split is part of one transaction)

**Refund link**:
The record that one transaction gives back all or part of another: an income and an expense, both real and neither a
transfer leg. A refund can be shared across several originals and an original can have several refunds, but the shares
never add up to more than the refund, nor, in one currency, to more than the original. A transaction is never on both
sides, so links form no chains. A link moves no balance, and it stays while either side is in the trash. While it
stands, neither side can change its type or, for a linked row, its currency, take an amount below what its links hold,
make an original look refunded by more than it cost, or become a transfer leg. Statistics net a link while both sides
count (see **Net spending**); trackers do not.
_Avoid_: Link (alone, that word belongs to transfers), match

**Refund**:
The side of a refund link that gives money back, whole or in shares.
_Avoid_: Reimbursement, chargeback

**Refunded**:
Said of the original of a refund link: the transaction that money came back for, in full or in part.
_Avoid_: Returned, reversed

**Original amount**:
The amount and currency actually paid, noted on a transaction booked in its account's currency (EUR 42.50 on a PLN
card). Optional, and only a note: it never changes a balance, a base-currency value or a statistic.
_Avoid_: Foreign amount, original currency (alone), refAmount (that is the base-currency value)

**Split**:
One part of a transaction assigned to its own category; the splits of a transaction add up to its amount and, while
they exist, replace the transaction's category.

**Category**:
A user's label for what a transaction was for, optionally nested under a parent category; built-in categories cannot
be changed.

**Payee**:
Who got or gave the money, with optional aliases that name the same payee.
_Avoid_: Merchant, counterparty

**Ignored payee name**:
A name on a user's list of names that are never to become a payee through CSV import, such as "CARD PAYMENT". Names are
compared without regard to case or surrounding spaces. The list does not stop the user creating such a payee by hand.
_Avoid_: Blocked payee, blacklist

**Tag**:
A free label; a transaction carries any number of tags, independent of its category.

**Default tags** (of a category):
Up to 20 tags a category carries for the transaction form to tick when the user picks that category. A transaction's tags
stay its own: changing a category's default tags never changes a transaction.
_Avoid_: Category tags (in the UI), auto tags

**Transaction template**:
Saved field values (account, type, amount, category, payee, note, tags) that fill the New transaction form. A copy: it is
not linked to any transaction, so changing or deleting it never changes a past transaction. Names are unique per user.
_Avoid_: Preset, shortcut

**Transaction group**:
A named set of transactions that belong together (a trip, a renovation), with an optional note. A transaction is in at
most one group, and a group holds 2 to 500 transactions. Adding or removing one leg of a transfer moves both legs.
Linking two transactions into a transfer puts them in the same place: if one is in a group the other joins it, and if
they are in different groups both leave them. When that group is full, the link still succeeds, membership stays as it
is, and the transfer can still be removed from the group.
A group changes no amount, balance or statistic and stores no money; its net is the list summary of its members that
are not in the trash. Deleting a group never deletes its transactions. Trashed members stay in the group and come
back on restore; a permanent delete takes the transaction out, and a group left with fewer than 2 transactions is
deleted.
_Avoid_: Folder, collection

**Group row**:
The one line that stands for a transaction group in the transactions list and in Latest transactions, in place of its
members, where the newest of them would be. It shows the group's name, how many transactions the whole group holds, its
first and last day and its net, and opens the group. It cannot be ticked. Any filter other than the date range, and the
trash, list the members one by one instead.
_Avoid_: Collapsed group, summary row

**Automation**:
An ordered rule for new transactions: when one matches its conditions (note, payee, account, amount, type, day of the
month), its actions set the category, payee or note, add tags or exclude it from statistics. Automations run in order
and the first one that changes the row wins; one that changes nothing falls through. It runs only on imports and on
API writes that ask for it, never on a transaction the user enters in the form or on an edit. An automation that names
a category, tag, payee or account that was deleted is paused, not deleted.
_Avoid_: Rule

## Budget

**Budget line**:
A spending limit for a set of categories, with an amount assigned per month in the base currency. Its Left is
Carried in + Assigned − Spent; what carries into the next month depends on its carry mode.

**Line group**:
A named set of budget lines (Bills, Everyday) with a subtotal. A line is in at most one group; deleting a group keeps
its lines, ungrouped. A group stores no money.
_Avoid_: Envelope, folder

**Budget note**:
Text of at most 1000 characters for a month, or for one line in one month. Blank deletes it. Copying a month's
assignments copies no notes.

**Spending pace**:
How much of a month's funding is spent against how much is usually spent by today. Funding is the positive carried in
plus the positive assigned; "usually" is the median share of previous months' spending made by the same day, falling
back to time elapsed in the month.

## Trackers

**Tracker**:
Watches spending over an optional date range (UTC days, both ends inclusive) and optionally against a limit in its own
currency, converted to the base currency at the latest rate when shown. It is either auto-add or holds hand-picked
transactions, stores no transaction money and never changes a balance. Archived trackers keep their figures.
_Avoid_: Budget, spending limit

**Auto-add**:
A tracker mode: every transaction in the tracker's categories, or in one of their subcategories, whose day is inside
the range is a member, worked out on every read. A split transaction counts only its parts in those categories.
Removing a member stores an exclusion so auto-add never brings it back; adding it again clears it. Transfer legs never
auto-add.

**Hand-picked**:
A transaction the user added to a tracker from the transactions list. The date range does not apply and it counts
whole, once, whatever its category. A hand-picked income lowers the tracker's spent amount.
_Avoid_: Manual

**Used (share)**:
Spent (expenses minus income of the tracker's members, never below 0) as a percentage of the limit, rounded half up to
one decimal. Above 100% the tracker is over its limit and Left is negative. Without a limit there is no share.
_Avoid_: Progress, utilization

## Recurring payments

**Recurring payment**:
A rule that says a transaction of a set amount, type, account and category is due every N days, weeks, months or
years from a start date, until an optional end date. Its schedule and account never change; a different schedule is a
new recurring payment. Its end date cannot fall before an occurrence that has a payment. Pausing it stops only
automatic recording; its occurrences can still be recorded, matched, unmatched and skipped by hand.
It has ended once it has no next occurrence within its end date. Moving the end date of an ended one later, or clearing
it, restarts it: its next occurrence is the first one from today (UTC) after the old end date that is not paid. Nothing
is recorded for the days in between.
_Avoid_: Subscription (as the general term; it is only one kind), recurring rule (in user-facing text)

**Kind (of a recurring payment)**:
What a recurring payment is for: a subscription, a bill or an installment. Every recurring payment, income or expense,
has exactly one; it is a subscription unless the user says otherwise, and the user can change it later.
_Avoid_: Type (that word means income or expense), category

**Installment**:
A recurring payment of the installment kind: a plan with a set number of payments, such as 12 for a laptop. It must
have an end date, and its number of payments is the number of occurrences from its start date to that end date, so a
skipped occurrence uses one of them up.
_Avoid_: Instalment, loan, installment (for one occurrence of the plan)

**Estimated amount**:
The amount of a recurring payment whose real amount differs from one occurrence to the next, such as an electricity
bill: what the user expects to pay or receive, until they record an occurrence at the real amount. Only a bill or an
installment can have one, and it is never recorded automatically.
_Avoid_: Variable price, approximate amount, forecast (for the amount itself)

**Occurrence**:
One day on which a recurring payment is due, as its schedule says. The next occurrence is the earliest one the user has
not yet recorded, matched or skipped; it is due, or overdue once its day has passed. An occurrence is paid while a
transaction pays it. An earlier occurrence that no transaction pays is not paid, whether the user skipped it or its
payment was unmatched, put in the trash or deleted.
_Avoid_: Period, instalment, due date (for the occurrence itself)

**Payment (of an occurrence)**:
The one transaction that pays an occurrence, either recorded from it or matched to it. A transaction pays at most one
occurrence, and an occurrence has at most one payment. A transaction in the trash pays nothing; restored, it pays its
occurrence again unless another transaction has taken its place, or the recurring payment's end date has since been
moved before that occurrence. A payment's type cannot change while it pays.
_Avoid_: Period transaction

**Record (an occurrence)**:
To create the transaction an occurrence asks for, on the occurrence's day and at the recurring payment's amount, or at
an amount the user enters in the account's currency: the next occurrence, by hand or automatically once it is due, or
an earlier one that is not paid, by hand. The amount of a recurring payment in another currency than its account's is
converted into the account's currency at the rate of the occurrence's day; without a rate, only an entered amount can be
recorded. An entered amount changes that transaction only, not the recurring payment.

**Match (a transaction to an occurrence)**:
To make an existing real transaction of the recurring payment's type the payment of the next occurrence or of an
earlier one that is not paid. Its account, amount and date may differ from the recurring payment's, and matching changes
nothing else on it.
_Avoid_: Link (that word belongs to transfers)

**Unmatch (a payment)**:
To stop a transaction paying its occurrence, whether it was recorded from it or matched to it. The transaction is kept
unchanged and the occurrence is left not paid.
_Avoid_: Unlink (that word belongs to transfers), revert

**Skip (an occurrence)**:
To pass over the next occurrence without a payment for it; it is then not paid.

**Candidate**:
A group of past transactions with a similar note, amount and rhythm on one account that no recurring payment covers,
offered to the user as a **Suggested recurring payment**. The user adds it as a recurring payment or dismisses it;
either way it is not offered again. Adding it matches none of the past transactions.
_Avoid_: Candidate and detected subscription (in user-facing text), suggestion (for the recurring payment made from one)

## Currencies

**Base currency**:
The one currency a user reports in; every account and transaction also carries its value in it.
_Avoid_: Main currency, home currency

**Ref amount**:
A transaction's amount in the base currency, priced at the exchange rate of the transaction's day.

**Revalue**:
Re-expressing every account and transaction in a new base currency after the user changed it, one account at a time;
each account is revalued as a whole from the amounts in its own currency, so revaluing it again gives the same result.
A value without an exchange rate for its day keeps its previous base-currency value and is reported as skipped.

**Base currency change**:
Switching the base currency: the new currency is saved at once, then the ledger is revalued account by account while
the user keeps working. A change covers the accounts the user had when it started; an account opened later is already
in the new currency. A change is running, failed or done; until it is done, accounts not yet revalued still carry
values in the previous base currency. A newer change replaces one that is running. Saving the same currency again
retries a change that failed, and starts one when the ledger has no change on record; after a change is done it
changes nothing. Budget amounts are in the base currency, so the change goes ahead only once the user agrees to clear
them; budget lines and their categories are kept.
_Avoid_: Base currency lock, revalue job

## Imports

**Import batch**:
The transactions created by one import, kept together so the whole import can be undone; undoing moves every one of
them that is not trashed yet to the trash, including ones edited since.

## Reporting

**Statistics**:
The income, expense and net worth figures the app reports, in the base currency: real transactions that are not
transfers and not excluded from statistics, on accounts that are not excluded from statistics.
_Avoid_: Stats (in user-facing text), analytics (for the figures themselves)

**Report range**:
The days an analytics report covers, in UTC, both ends included, grouped by day, week (ISO, from Monday), month,
quarter or year.
_Avoid_: Period

**Previous range**:
The range a report compares with: the same number of whole months immediately before when the report range is whole
months, otherwise the same number of days immediately before.

**Savings rate**:
Net (income minus expenses from statistics) as a share of income over a report range; none when there is no income.

**Money flow**:
Where a report range's income went: from income sources through spending categories to what was saved, or from savings
when spending was larger. Refunds reduce their category's spending.

**Pivot report**:
A table of income or expenses from statistics by category, subcategory, payee or tag (rows) and by week, month,
quarter or year (columns).

**List summary**:
The count, income, expense, net and transfers of the transactions a list shows, or of the rows ticked in it, in the
base currency. It describes the list, so planned and excluded transactions count when the list shows them; a transfer
counts once, as a transfer. A list opened under a report figure (the `measure` filter) is the one exception: it
shows only what statistics count, and its summary is that figure: income gross, or Net spending within each category
and column of the report, with the other figures zero. A linked refund counts there under the category of what it
refunds.
_Avoid_: Statistics, totals

**Net spending**:
A category's expenses less its refunds in a month, in the base currency, never below 0. A refund linked to a purchase lowers the purchase's categories (its splits pro rata) by the base value of its share, in the month of the refund, and adds no income: a 100 Food expense refunded by a linked 30 income leaves Food at 70, expenses at 70 and income at 0, and a refund in a later month lowers that month and leaves the purchase's month as it was. The part of a refund that is not linked counts as before, and so does a refund while either side is planned, in the trash or excluded from statistics. A link never takes off more than its original or its refund holds. A child category's net spending counts in its parent only on the watchlist and in the pivot report; Analytics and the Expenses structure keep one figure per assigned category. The pivot report's payee and tag figures also net each category apart before adding them up. A month's total expenses can go below zero when its refunds exceed that month's spending; per-category figures stay at or above zero.
_Avoid_: Spending (when refunds matter), expenses

**Watched categories**:
The categories the dashboard's watchlist follows month by month: one to twenty, shown in the order of the category
list, and one of the user's preferences. Until the user chooses their own, or once none of the ones they chose exists
any more, the server picks the five root categories with the most net spending over the last six months.

**Dashboard layout**:
Which widgets the dashboard shows and in what order, and one of the user's preferences. Until the user chooses their own it is every widget, in the default order. A widget the app does not know, or does not find in the user's list, never breaks it: unknown ones are ignored and new ones show at the end.
_Avoid_: Dashboard settings

**FIRE number**:
The net worth at which the user is financially independent: a year's spending divided by the withdrawal rate, times 0.7
for the lean type, 1 for the regular and 1.5 for the fat. The year's spending is the average monthly expense of the
last complete months, times 12.
_Avoid_: FI number, target (alone)

**Saved (FIRE)**:
The user's net worth today: the figure the FIRE progress measures against the FIRE number. It is the same figure as the
Net worth widget on the same day, not a sum of investments.
_Avoid_: Portfolio, invested

**FIRE progress**:
Saved as a share of the FIRE number, never below 0 and, until the number is reached, never above 99.9 %. The FIRE
assumptions (withdrawal rate, expected return, inflation, type, birth year) are one of the user's preferences and change
only this projection, never a balance or a statistic.
_Avoid_: Retirement progress

## Settings and preferences

**Settings**:
A user's choices that change what the app's figures mean, such as the base currency or whether credit limits count
against own funds.
_Avoid_: Preferences (for these)

**Preferences**:
A user's choices about what the app shows them and how, kept with their account so they are the same on every device,
such as their watched categories. A preference never changes a figure; a choice that does is a setting. A preference
the user has not chosen reads as its default, and resetting it brings the default back.
_Avoid_: Settings (for these), options

Choices that belong to one browser, such as hiding amounts or keeping the sidebar collapsed, are neither: they stay on
that device and do not follow the user.

## Website

**Site**:
The public marketing website at money-tracker.online: the home page and the legal pages. It is separate from the app,
where users sign in and keep their ledger.
_Avoid_: Landing page (for the whole site), website (alone, when the app could be meant)

**App**:
The product users sign in to at app.money-tracker.online.

**Legal pages**:
The site's Privacy Policy and Terms of Service: the commitments the operator makes to users. There are exactly these
two; an editor cannot add another.

**Site content**:
The words, links and choice of pictures the site shows: the home page and the legal pages. The site's layout and
behaviour, its sections, the screenshots themselves and the links the code depends on (sign-up, demo, repository,
licence) are not site content. The real site content is what production shows; an editor changes it there, without a
release. The site content on staging is for trying changes and is never copied to production.

**Section**:
One fixed part of the home page, such as the hero, the feature cards or the FAQ. The sections and their order are part
of the site, not site content: an editor changes a section's words and lists, never which sections exist or where they
stand.
_Avoid_: Block (EmDash's name for a freely placed piece of a page)

**Content model**:
The fields and lists an editor can fill on each page, such as a section's title or the FAQ's questions. It belongs to
the site, not to site content: it changes only with a code change. Staging and production each keep their own copy of
it, which the editor brings in line by hand after such a change reaches them.
_Avoid_: Schema (for the editor-facing idea)

**Editor**:
A person allowed to change site content. Today there is one: the project owner.
_Avoid_: Admin, author (role names inside the content management system)

**Starting content**:
The site content a new, empty copy of the site begins with, before an editor changes anything. Local copies, tests and
a freshly created staging or production site start from it.
It does not follow edits made in production.
_Avoid_: Seed (for the content itself; the seed is the file that carries it)

**Launch**:
The moment the site opens to the public and to search engines. Until then only the operator's team can reach the
production site. Staging never opens to search engines.
_Avoid_: Go live (EmDash's name for its own search-engine switch)

**Staging**:
The rehearsal copy of the site and the app, where changes land before a release reaches production.
_Avoid_: Staging (for EmDash's status of a site hidden from search engines)

## Sign-in

**Sign-in method**:
One way a user can sign in to their user account: a password, Google, GitHub or a passkey. Every user has a password
or a Google or GitHub sign-in, because those are the ways to sign up; a passkey is only ever added to them.
_Avoid_: Account, login account (an **Account** is a place where money is kept), login (as a noun)

**Passkey**:
A sign-in method kept by the user's device or password manager and unlocked with the device's fingerprint, face or
PIN every time, so no password is typed. A user can have several, one per device or manager. Each has a name the user
can change, which starts as the browser and device it was added on, such as "Chrome on Mac". A passkey works only at
the address of the app it was added at: one added on staging does not work in production, and one made for another
copy of the app does not work here. Removing a passkey in the app stops it working but leaves it on the device until
the user deletes it there.
_Avoid_: Security key (one kind of device that can hold a passkey), WebAuthn credential (in user-facing text)

**Recent sign-in**:
A sign-in within the last 24 hours. Adding a passkey, setting a password and disconnecting Google or GitHub need one;
a user whose sign-in is older signs in again first.
Staying signed in does not make a sign-in recent.
_Avoid_: Fresh session (in user-facing text), re-authentication

**Session**:
One browser or device where a user is signed in. It ends when the user signs out, when it expires, or when the user
signs it out from Settings > Sign-in. Changing the password ends every other session, and resetting it ends every
session.
_Avoid_: Login (as a noun), device (a device can hold several sessions)

## Demo

**Demo account**:
A temporary account a visitor gets with one click, filled with sample data and removed 4 hours later. It is a real
account in every way except that it cannot be tied to a person: its email is a made-up address nobody can receive mail
at, and changing the email or password, linking a sign-in method or adding a passkey, deleting the account by email, restoring a backup, MCP,
sharing and billing are refused. Signing up from a demo starts an empty account; the demo data is not carried over.
_Avoid_: Trial, guest, anonymous user, test account

**Demo start**:
A request for a demo account that passed every check and began creating the account. The daily limits count demo
starts per UTC calendar day, for each visitor's network and in total; a start whose account then fails to fill still
counts.
_Avoid_: Demo request, demo attempt (both also cover requests that were refused)

**Sample data**:
The made-up ledger a demo account starts with: four accounts in three currencies, three years of transactions, and
enough budgets, goals, recurring payments and watched categories that every dashboard widget has something to show.
The same day and seed give the same ledger, and it is written through the account's own ledger writer like any other
data.
_Avoid_: Fixture (outside tests), dummy data, seed data
