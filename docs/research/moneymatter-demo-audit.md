# MoneyMatter live demo audit

Source: https://moneymatter.app/ (live demo), audited 2026-12-03 (demo clock). Research only; nothing was submitted, deleted, or changed (theme was switched to Dark and restored to Light).

Screenshots (not committed): `/private/tmp/claude-501/s/350310466636/scratchpad/demo-shots/<page>/<page>-<nn-section>-<desktop|phone>.png`. Desktop shots are about 1440 wide, phone shots 390 wide. The main content scrolls inside an inner container, so full-page shots were taken with a tall viewport. Not every page has a phone shot (see "Unverified / not reachable"). Only a subset of shots was visually reviewed; design remarks on other pages come from page text and structure and are marked "unverified" where relevant.

## Overview

- Entry: landing page title "Open-Source Budget Tracker & Personal Finance App | MoneyMatter". Buttons "Try for free" (/sign-up) and "View live demo". A "40-day free trial." line is shown. Live demo section copy: "Click around a real account" / "The demo opens a full account with sample data. No signup needed." / "No signup · sample data".
- "View live demo" signs in directly and lands on /dashboard. Nothing is asked (no email, no password).
- Account: `demo-<uuid>@demo.local`, avatar "D". Base currency USD; also EUR (1 EUR = 1.0907 USD) and PLN (1 PLN = 0.2455 USD).
- Banner on every page: "You're exploring a demo with sample data (resets in 3h 59m). Sign up to create your own account." The demo resets about every 4 hours. Some values drift between loads (crypto portfolio $14.05k to $13.98k; total balance $151,449.68 to $151,379.68).
- Stack hints: Tailwind, shadcn-style components, reka-tabs; purple brand colour.
- Layout: left sidebar, top bar, main content, optional right "Quick start" panel. Phone: hamburger drawer (duplicates the sidebar) plus a 4-icon bottom tab bar.

## Global navigation

Sidebar (accordion; opening one group closes another):

| Group        | Items (route)                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard    | /dashboard                                                                                                                                   |
| Accounts     | All accounts /accounts, Loans /loans, Investments /investments, Venture /venture                                                             |
| Transactions | All transactions /transactions, Groups /transaction-groups, Optimizations /transactions/optimizations, Automations /transactions/automations |
| Planning     | Budget /budget, Goals /goals, Trackers /planned/trackers, Recurring payments /planned/recurring-payments                                     |
| Analytics    | /analytics (redirects to /analytics/trends-comparison)                                                                                       |

- Accounts section in the sidebar: sort icon, gear, "+"; groups with balances: Bank accounts ≈$61.1K (Day-to-day ≈$22.7K: Cash PLN 4,291.09, Main Checking $21.61k; Savings & Goals $38.7K: Savings $38.74k; Travel ≈-$349: Travel Card -€307.60), Portfolios ≈$29.8K (Crypto Portfolio $14.05k, Growth Portfolio $15.72k), Ventures 3 (Helios Robotics - Series B $48k, Nimbus AI - Series A $0.00, QuickBite - Seed $0.00), Vehicles $44.6K (BMW X5 $23.45k, Toyota Corolla $21.2k), Loans -$38.3K (Car Loan -$15.4k, Personal Loan -$7,200.00, Student Loan -$15.75k).
- Sidebar footer: user menu (Account details, Help & docs, Community, Logout; Logout not clicked), "Hide amounts" eye toggle, "Collapse sidebar", resizable sidebar separator.
- Top bar: "Add transaction" with dropdown "More ways to add data" (Import data: "CSV file or bank statement" leading to /settings/data-management/import); "Send feedback"; bank-connections icon (popover "Banks connections sync status - No bank accounts connected - Connect"); Notifications (badge 2: "Goal reached: New laptop - You've saved $5,810.94.", "Goal reached: Emergency fund - You've saved $15,495.85."; "Mark all as read"); Settings gear (/settings).
- Right edge: collapsible "Quick start" panel with badge "17": "Use our quick start guide to learn about everything MoneyMatter can do for you." "3 of 20 complete" 15%. Categories: Getting started 2/2, Advanced transactions 0/5, Organize your finances 1/6, Connect & import 0/1, Explore analytics 0/2, AI features 0/2, Sharing & household 0/2. "Dismiss permanently" link.
- Settings sub-nav. PERSONAL: Appearance, Language, General, Security. WORKSPACE: Currencies, Categories, Tags, Payees, Accounts groups, Import/Export, AI, Shared with me, Household. Plus "Help & docs" (external, docs.moneymatter.app) and "Collapse".
- Analytics sub-nav: Trends comparison, Cash flow, Net worth history, Pivot; INVESTMENTS: Net worth drivers, Contributions, Investment projection, FIRE; "Collapse".
- Phone bottom bar: dashboard, accounts, transactions, analytics. Planning and Settings are reachable only via the drawer / top bar.

## Pages

### Dashboard (/dashboard)

- Purpose: overview of the current period.
- Header: period selector "Current month" with prev/next; "Customize" button. Customize mode: Cancel/Done, dashed widget borders, drag handles, size toggles (1x1, 2x1, 3x1, 1x2), red remove button, Ring/Numbers toggle on FIRE. Not saved.
- Widgets in order:
  1. Balance trend: "Total" combobox, $151,449.68 "TODAY", +$3,552.92 +2.4% "vs previous period", area chart.
  2. Latest transactions: "Upcoming" row (Apple One, Scheduled, Dec 5, $19.95, "Mark paid"), "View all".
  3. Cash flow: +$5,237.29 DECEMBER 2026 +94.7% "vs previous"; Income $5.51K / Expenses $270.01 / Saved 95%; "PREVIOUS PERIODS TREND" bars with savings-rate line.
  4. Expenses structure: $270.01, -93.25%, donut; links "See transactions", "Open in Analytics".
  5. FIRE progress: 6.5% "TO FIRE", 24 yrs 6 mos, June 2051, "On pace vs Dec 2025", Saved $90.9K of $1.39M, next milestone 25% in 7 yrs 7 mos (Jul 2034), FIRE number $1.39M at 4.0%.
  6. Categories watchlist: Food & Drinks -$100.28, Housing $0.00, Transportation $0.00, Life & Entertainment -$84.45, Income $5,507.30, two dashed "Add category" buttons.
  7. Credit utilization: 11% utilized, $348.89 / $3,272.10; Travel Card €307.60 / €3,000.00, 10%.
  8. Recurring payments: $149.90 (2.5% of avg income), 7 active, ~$1,798.80 per year, next 30 days $133.91, "UPCOMING 1 due", "Mark paid".
  9. Average tax rate: 4.3% of income, $3.17K / $74.4K, last 12 months avg $265, bars, "Taxes 100%".
- Observed problems: Balance trend x labels duplicated ("Dec 1, Dec 1, Dec 2, Dec 2, Dec 3") and y labels clipped; Latest transactions rows truncated (account names "Main...", tags clipped); duplicate "Add category" button; a duplicate hidden "Customize" button in the DOM. With the Quick start panel open, widgets squeeze and truncate.
- Phone: single-column cards. The Cash flow card content is wider than the other cards' padding (misaligned). Categories watchlist adds sparklines.
- Dark theme: works on the dashboard (body background rgb(11,9,8)).
- Shots: `dashboard/` (top, full, customize, quickstart, dark; phone full).

### Accounts (/accounts)

- Controls: sort combobox ("Auto"), "Add vehicle", "Create account".
- Summary: TOTAL BALANCE ≈ $61,084.74, ASSETS $61,433.63, LIABILITIES -$348.89, VEHICLES $44,645.11.
- BANK CONNECTIONS: "Connect bank" button, "No banks connected yet - connect one to sync balances automatically."
- MANUAL ACCOUNTS (4): expandable groups Day-to-day (2 accounts ≈ $22.69k), Savings & Goals (1, $38.74k), Travel (1, ≈ -$348.89). Rows: Cash (Cash, PLN), Main Checking (Current account), Savings (Saving account, USD), Travel Card (Credit card, EUR).
- VEHICLES (2, $44.65k): BMW X5 (2021 BMW X5, $23,445.11), Toyota Corolla (2025 Toyota Corolla, $21,200.00).
- Create account dialog (opened, not submitted): Account name, Currency (USD - US Dollar), Initial balance ("What should I enter?"), Account category (General), Default payment type (None), Credit limit, External URL (optional), Create / Close.
- Account detail (/account/<id>): header "Main Checking 21,610.11 USD"; tabs Details / Data connection / Sharing / Settings; fields Credit limit 0.00 USD, Initial balance 5,000.00 USD, Account category Current Account, Default payment type None, External URL Not set, Currency USD (main). Also a Transactions tab, a disabled "Analytics (soon)" tab, "View all", recent transactions.
- Shots: `accounts/`, `detail/account-detail-01-desktop.png`, `dialogs/`.

### Loans (/loans)

- "Add loan" (form not opened). Total outstanding $38,350.00; 26.3% of $52,000.00 principal repaid; stacked bar (Student $15,750 / Car $15,400 / Personal $7,200). Monthly obligation $1,008.00, Avg APR 6.48%, Interest projected $5,735.83, Debt-free Jun 2035.
- Table columns: LOAN, PROGRESS, BALANCE, APR, MONTHLY, PAYOFF, INTEREST LEFT.
- Rows: Personal Loan (Marcus by Goldman Sachs; 40.0% paid, 21 mo left, $7,200.00 of $12,000.00, 9.90%, $387.00, Sep 2028, $649.02); Student Loan (SoFi; 12.5%, 102 mo, $15,750 of $18,000, 4.50%, $187, Jun 2035, $3,213.24); Car Loan (Chase Auto Finance; 30.0%, 40 mo, $15,400 of $22,000, 6.90%, $434, Apr 2030, $1,873.57).
- Loan detail (/loans/<id>): "Back to loans", "Record payment", "Edit", "More". Current balance $15,400.00, APR 6.90%, original principal $22,000, term 60 months, start Jun 3, 2025, balance as of Dec 3, 2026, payment day 15. Projection: paid 30.0%, payoff Apr 3, 2030, 40 months remaining, interest remaining $1,873.57, next month's interest $88.55 / principal $345.45, planned payment $434.00. Payoff chart with "Custom payment" vs Minimum/Planned. "Recent payments - No payments recorded against this loan yet." "Timeline - No history yet".
- Possible data inconsistency (unverified): start Jun 2025 plus 60 months would be Jun 2030, but payoff shows Apr 2030.
- Shots: `loans/`, `detail/loan-detail-01-desktop.png`.

### Investments (/investments)

- "Create portfolio" button appeared faded (cause unverified). Heading weight lighter than other page titles.
- Cards: Crypto Portfolio $14.07k, -$3,094.60 (-19.75%), cost basis $15.67k, "Demo portfolio of crypto holdings"; Growth Portfolio $15.72k, +$1,801.75 (+20.21%), cost basis $8,915.92, "Demo portfolio of US equities and ETFs".
- Portfolio detail (/portfolios/<id>): Transfer / Edit; Value / Return % toggle; ranges 1W 1M 3M YTD 1Y All; total value $14,071.74, -$9,310.86 (-39.82%) "market loss · 1Y"; net deposits $17,166.35; unrealized -$3,094.60; time-weighted -40.87%. Tabs Holdings 3 / Analytics / Activity / Watchlist; Import, Add symbol. Holdings: BTC 0.15, $51,670.00, $7,750.50, 61.7%, -$673.57 (-8.00%); ETH 2, $1,573.12, $3,146.24, 25.0%, -$1,906.64; SOL 25, $67.00, $1,675.00, 13.3%, -$514.39. Cash: Add cash transaction, Transfer, Exchange currency, USD $1,500.00.
- Note: list shows -19.75% while detail shows -39.82% (different measures: unrealized vs 1Y market loss; labels differ, unverified which is which).
- Shots: `investments/`, `detail/portfolio-detail-01-desktop.png`.

### Venture (/venture)

- Subtitle "Track private venture investments - SPVs, syndicates, fund deals." Buttons "Manage platforms", "Add deal" (not opened). H1 larger than other pages.
- Cards (platform AngelList): Helios Robotics - Series B (OUTSTANDING, principal $30,000, entry fee $0, 03 Dec 2024); QuickBite - Seed (WRITTEN OFF, $15,000, 03 Dec 2023); Nimbus AI - Series A (FULLY EXITED, $25,000, 03 Dec 2022).
- Deal detail (/venture/deals/<id>): "Back to deals", Edit, Delete (not clicked). DEAL TERMS: principal $30,000, entry fee $0, carry 20%, hurdle 0%, 03 Dec 2024. PERFORMANCE: cost basis $30,000, current value $48,000, distributions $0, P&L $18,000 (60%), TVPI 1.60x, DPI 0.00x, IRR 26.49%. NOTES. EVENTS TIMELINE with "Add event" (NAV UPDATE 03 Nov 2026 $48,000; INITIAL INVESTMENT 03 Dec 2024, OUT OF WALLET $30,000).
- Shots: `venture/`, `detail/venture-deal-detail-desktop.png`.

### Transactions (/transactions)

- Toolbar: list/table view toggle; "Views" (empty: "No saved views yet. Set up filters, then save them as a view." / "Save as new view"); "Filters" menu (Type, Tags, Payees, Trackers, Amount range, Transfer kinds, Refunds, Transfers, Planned, Attachments); search "Search notes, payees and tags"; "Date or range"; "All accounts"; "All categories"; "Reset"; "Table settings"; "Trash"; Focus mode.
- "Upcoming" panel (Apple One, Scheduled, USD 19.95, "Mark paid", hide eye).
- Summary chip "2360 $85,884.26".
- Table: checkbox; Date (sorted desc); Category; Amount; Base amount; Account; Payee; Note; Tags (off screen without horizontal scroll); "Open details" icon. Many cells truncated with "...".
- Table settings: "Columns 8 visible", "Always show locked cells", "Reset to defaults"; columns Date, Category, Amount, Base amount, Original amount, Account, Payee, Note, Tags, Categorized by, Group, Refund, Split.
- Add transaction dialog (not submitted): header, Templates dropdown, tabs Expense / Income / Transfer. Left: Amount (USD), Account ("Several accounts" toggle, Main Checking USD, "Planned"), Category (Communication, PC; "Split"), Datetime (03.12.2026, 20:29), Payee. "MORE OPTIONS": Payment type (Credit card), Note, Tags, Attachments (appears locked in demo), chips External URL, External reference, Location, Original amount, Exclude from stats, Link refund. Footer "Create more" toggle and "Create ⌘↵". Coloured top bar (red for expense).
- Phone list: rows show payee logo, category, tag pill, payee, amount, date; transfer rows show "Main..." and "Travel..." truncated; tag pills clip ("Want" shown as "Wan", "Subscription" as "Sub"); the floating Quick start badge overlaps the last visible amounts (seen on -$367.44).
- Shots: `transactions/`, `dialogs/dialog-add-transaction-desktop.png`.

### Groups (/transaction-groups)

- "Transaction groups - Bundle related transactions, like a trip or a transfer chain, and see them together." Columns Name / Transactions / Date / Net. Seven "Trip to Europe, <Month Year>" rows, 3 transactions each (Sep 2026 -$785.27, Apr 2026 -$785.44, Nov 2025 -$760.25, Jun 2025 -$903.69, Jan 2025 -$1,102.59, Aug 2024 -$594.81, Mar 2024 -$897.70).

### Optimizations (/transactions/optimizations)

- "Tools to help you organize and clean up your financial data." Four cards: Transfer matching, AI categorization, Reconciliation, "Apply a rule to past transactions". Cards not opened.

### Automations (/transactions/automations)

- "Tips", "New automation". Copy: "Run on new transactions from bank sync, file imports, and API or MCP apps that ask for them. First matching rule wins - drag a rule to reorder." "Compact / Detailed" toggle, "Show all". Ten rules: Rideshare -> Taxi, Coffee runs, Grocery stores, Acme payroll, Tag subscriptions, Travel accounts -> Vacation, Flag big purchases, Rent on the 5th, Bank fees, Work expenses (Disabled). Each shows match counts, last-match date, conditions, actions.

### Budget (/budget, redirects to /budget/<uuid>)

- Title "Monthly budget"; period picker "1 - 31 Dec 2026" with "Current" badge and "Day 3 of 31 · 28d left"; "How budgeting works".
- Summary strip: ASSIGNED $4,490.00, SPENT $270.01, AVAILABLE $5,436.98, OVERSPENT $0.00 (label truncated "OVE...", "0 LINES"); "Options"; icon buttons.
- Table LINE GROUP / ASSIGNED / ACTIVITY / AVAILABLE. BILLS: Rent ("starts fresh"), Utilities, Phone & internet, Subscriptions (Funded). EVERYDAY: Groceries (Funded), Eating out ("carries surplus & deficit", 78% used), Transport, Car, Shopping. LIFE: Health & fitness, Fun, Travel. Total · 12 lines $4.49K / -$270.01 / $5.44K. "Add line".
- Right panel "Period overview": Breakdown (Carried over $1,216.99 + Assigned $4,490 + Activity -$270.01 = Available $5,436.98), Note (0/1000), Scheduled (6, outflows $133.91), Assigned vs spent (Jul-Dec bars, "$270.01 of $4,490.00 · 6%, avg 98% used"), Spending pace (Spent 5% vs Usually by today 7%), Goals (Period targets $1,085.65, Still needed $0.00, "Add expected income").
- Problems: line names truncated on desktop ("R...", "Phone & int...", "Transpo...", "Shoppi...", "Health & fit..."); badge overlaps the "Eating out" name; phone also truncates "Monthly ..." title and "Ea..." line name.
- Phone: progress-bar rows with "x% used · $a of $b" captions are readable; the period overview panel is not visible in the phone capture (unverified where it went); the page ends with large blank space.
- Shots: `budget/`.

### Goals (/goals)

- "How goals work", "New goal". Copy: "Your goals need $2,117/mo, you save a median $1,756/mo - That's $362 a month short." Filter "Show goals: All / Behind schedule". ACTIVE 2: Trip to Japan (62%, On track, $11.62k of $18.5k, needs $1,150/mo by Jun 2027); Car down payment (25%, On track, $5,811 of $23.2k). ENDED 2: Emergency fund (100%, $15.5k of $15.4k), New laptop (100%, $5,811 of $5,800), both "reached 3 Dec 2026".
- Note: 2,117 - 1,756 = 361, shown as $362 (rounding of medians, unverified).

### Trackers (/planned/trackers)

- "Track spending and monitor financial events", "New tracker"; filters All / Auto-add on · 3 / Hand-picked. ACTIVE NOW 3: Shopping (auto, Nov 3 -> Dec 3, 2026, 4 tx, Used 91%, Last day, -$673.35); Eating Out (17 tx, 114%, -$469.05); Groceries (6 tx, 73%, -$413.36).

### Recurring payments (/planned/recurring-payments)

- "Track recurring payments, bills, and income"; "Discover", "Add recurring payment"; filters All / Subscriptions / Bills / Installments; "All time"; Sort "Due date · soonest". Monthly spending ~$149.90/mo (2.5% of avg income), projected $1,798.80/yr, active 7. Groups: DUE THIS WEEK (2) Apple One $19.95 in 2 days, Spotify $9.99; LATER THIS MONTH (4) YouTube Premium $13.99, Adobe Creative Cloud $54.99, Amazon Prime $14.99, ChatGPT Plus $20.00; UPCOMING (1) Netflix $15.99 in 30 days.
- Detail (/planned/recurring-payments/<id>): Pause, Delete; BASICS (Amount, Type, Currency); SCHEDULE (Frequency Monthly, Next expected Dec 5, 2026, "Remind me before due date", "Also email me Off"); AUTOMATION ("Match bank transactions - 2 matching rules configured", Account Main Checking (USD)); ORGANIZE (Category, Tags); NEXT DUE with Skip / Mark paid; PAYMENT HISTORY by month (Paid/Upcoming, "View transaction"). Dates there use ISO ("Due 2026-12-05").

### Analytics (/analytics/*)

- Trends comparison: Expenses/Income toggle, period picker "Current month", Filters, "All categories", "Transactions ->". Expenses $270.01, "93% vs previous period ($4,002.61)". Category breakdown (By level / Detail; donut: Food & Drinks $100.28 37%, Shopping $85.28 32%, Life & Entertainment $84.45 31%). Over time (Monthly; Per period / Cumulative; stacked bars Jan 26 to Dec 26; the Average $4,240.59 label overlaps bars). Transactions (Largest / Recent).
- Cash flow: year "2026", "Monthly"; Income $74,363.26, Expenses $50,887.10, Net savings $23,476.16, Savings rate 32%; chart; "Current month - Detail" flow diagram (Sources L2 · Expenses L1, Top 8; Income $5,507.30, Expenses $270.01 (5%), Saved $5,237.29 (95%)). Some flow labels truncated ("Food...", "Shoppi...", "Life & E...").
- Net worth history: "All assets / All liabilities", "Weekly"; current net worth $150,881.14, period change -$22,203.44 (-12.8%), avg liabilities $38,780.23; series Cash & accounts, Investments, Vehicles, Ventures, Liabilities, Net worth, Avg. liabilities. Differs from the dashboard $151,449.68 (cause unverified).
- Pivot: Rows Category, Columns Months, Measure Expenses, Period 2026; tabs Categories / Payees / Accounts; month-over-month deltas include extreme values (+10714%, +6637%, +5223%). Phone: table scrolls with columns Category / Jan 2026 / Total only (other months not seen, unverified how to reach them).
- Net worth drivers: "Saved vs. grown", "All portfolios", "Monthly"; "26% of your net worth sits in investments (was 36% in Jan 2026)"; Growth crossover (portfolio value needed $939,046.40, 2% of the way, gap $915,759.40, ~15.2 yr; assumptions 80% share, S&P 500 ~10%); "Plan for FIRE" link; "not financial advice".
- Contributions: total contributed $6,243.89 (57%), share of savings 27%, average per period $520.32.
- Investment projection: "$151.5K · $2.1K/mo · 10yr" with Configure; total invested $402,469.08; nominal final $810,919.98; real final $603,400.62; real multiplier 1.5x; note "Based on constant 10%/yr return...". Sub-nav label truncated "Investment projecti...".
- FIRE: TIME TO FIRE 24 yrs 6 mos (June 2051; range Jun 2047 to Nov 2057), "On pace vs Dec 2025 · 1 year ago"; Spending $55,591/yr (Auto), Saving $1,988/mo (Auto); Progress 6.5% · $90.9K of $1.39M; supports $303/mo today. Cards Lean FIRE $973K (19 yrs 3 mos), Regular FIRE $1.39M (24 yrs 6 mos, selected), Fat FIRE $2.08M (31 yrs 1 mo), Barista FIRE (needs "Add part-time income"), Coast FIRE (needs "Add birth year"). Forecast chart with 25/50/75% milestones; "Adjust assumptions" accordion. "Saved $90.9K" differs from portfolios (~$29.8K) and net worth (~$151K); basis unexplained (unverified).
- Shots: `analytics/`.

### Settings (/settings/*)

- Appearance: Theme Light / Dark / System; Sidebar sections toggles (Bank accounts, Portfolios, Ventures, Vehicles, Loans); Sidebar navigation (Loans, Investments, Venture); "Use short currency symbols"; Payee logos.
- Language: English, Українська; community translations (Español, Deutsch, Français, Slovenčina, Bahasa, Русский, Português (Brasil), Italiano); Crowdin link.
- General: Pay cycle starts on (1); Include credit limits in balance; Match transfers with manual accounts; Import pending bank transactions; Bank sync schedule (07:00 / 19:00); Count categories as savings; Tax categories (Taxes); Income categories (Income); Match categories to transaction type; Default account; Show archived accounts; iPhone Add Expense (Show bank-connected accounts, Hidden categories); Quick start guide toggle; Show upcoming transactions. Settings below that were not read (unverified).
- Security (/settings/security/*): tabs Login methods (Google, GitHub, Apple "Not connected"/Connect; Password set; Passkeys none, "Add passkey"), Active sessions (Chrome, Current, last active 3 minutes ago), Password, Backup & restore (Download backup "Has limitations"; "Restore from backup - Replace all current data..."; "Select backup file"; attachments not included), Danger zone (Wipe data, "Delete my account"; not clicked).
- Currencies: "Add custom currency", "Add a currency"; USD Base, Euro Live (1 account), Polish Zloty Live (1 account).
- Categories: "80 categories", "Add category", Organize, drag to re-parent; top level Communication, PC / Financial expenses / Food & Drinks / Housing / Income / Investments / Life & Entertainment / Shopping / Transportation / Vehicle / Other (system).
- Tags: Want, Need, Must, Reimbursable, Vacation, Subscription; "Add tag".
- Payees (-> /settings/payees/manage): "Master list of merchants you transact with"; tabs Manage / Settings; Select; list with amounts and counts (e.g. Dunkin' -$471, 75 tx; Safeway -$5,922, 74 tx; Acme Corp +$217,465, 40 tx).
- Accounts groups: "Account groups", "Add group", 3 groups, Organize.
- Import/Export (/settings/data-management): Import tab: "Import from any text source (AI-powered)", "Import CSV, OFX or QFX statement", "Import from YNAB", "Wallet (BudgetBakers)", "Microsoft Money", "Want more options? Request here", Import history. Export tab: "Export your data - Download a zip for spreadsheets, taxes, or migrating"; "Not sure whether you need Export or Backup?". Nothing was run.
- AI (-> /features): tabs AI features, AI models ("No AI models yet", "Add model"), Connectors (MCP). "Included AI usage 0% used, Resets on 1 January". Six features (Transaction categorization, Statement parser, Investment transactions import, Invoice matching, Tracker matching, Transfer matching), each "Server · MoneyMatter AI · included".
- Shared with me: empty state "Nothing shared with you yet".
- Household: invite form (Email, Permission "Can edit", Write scope "Can edit any transaction", "Send household invite"), owner row "@demo-... You - owner", "No one has joined your household yet.", "Households I'm in". Not submitted.
- Shots: `settings/` (desktop only).

### 404

- Reached by a guessed URL (/settings/ai/connectors): "...s off the books - We couldn't find what you were looking for. The link may be broken, or the page may have moved. You tried to visit: <path> - Take me home". Not a product bug. Shot: `errors/`.

## Functionality seen

| Feature                                                                                  | Page                            | Notes                                                       |
| ---------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------- |
| One-click demo sign-in                                                                   | Landing                         | No credentials; resets about every 4 h                      |
| Dashboard widgets with customize (drag, resize, remove)                                  | Dashboard                       | Not saved in this audit                                     |
| Period selector                                                                          | Dashboard, Budget, Analytics    | Current month with prev/next                                |
| Hide amounts toggle                                                                      | Sidebar                         | Privacy mode                                                |
| Multi-currency (USD, EUR, PLN) with live rates                                           | Accounts, Settings > Currencies | Base-currency mirror shown on transactions                  |
| Manual accounts with groups, credit limits                                               | Accounts                        | Bank connection UI present, none connected                  |
| Vehicles as assets                                                                       | Accounts                        | Year/make/model                                             |
| Loans with payoff projection and custom payment scenario                                 | Loans                           | Record payment, edit                                        |
| Portfolios with holdings, return %, watchlist, import                                    | Investments                     | Cash, transfer, exchange currency                           |
| Venture deals (TVPI, DPI, IRR, events)                                                   | Venture                         | Platforms manager                                           |
| Transactions table and list, filters, saved views, table settings, trash                 | Transactions                    | 2360 rows in demo                                           |
| Add transaction (expense/income/transfer, split, templates, tags, location, refund link) | Dialog                          | Attachments locked in demo                                  |
| Transaction groups                                                                       | Groups                          | Trip bundles                                                |
| Transfer matching, AI categorization, reconciliation, retro rules                        | Optimizations                   | Cards only seen                                             |
| Rule-based automations                                                                   | Automations                     | Ordered, first match wins                                   |
| Envelope-style monthly budget with carry-over modes                                      | Budget                          | Rent "starts fresh", Eating out "carries surplus & deficit" |
| Savings goals with pace check                                                            | Goals                           | Notifications on reached                                    |
| Trackers (spend by tag/filter)                                                           | Trackers                        | Auto-add or hand-picked                                     |
| Recurring payments with reminders and bank matching                                      | Recurring                       | Mark paid, skip, pause                                      |
| Trends, cash flow, net worth, pivot reports                                              | Analytics                       |                                                             |
| Investment analytics (drivers, contributions, projection)                                | Analytics                       |                                                             |
| FIRE calculator with variants                                                            | Analytics, Dashboard            | Barista/Coast need extra input                              |
| Import (CSV, OFX/QFX, YNAB, Wallet, MS Money, AI text) and Export zip                    | Settings                        | Not executed                                                |
| Backup / restore                                                                         | Settings > Security             | Not executed                                                |
| Passkeys, social login, sessions                                                         | Settings > Security             |                                                             |
| Household sharing / Shared with me                                                       | Settings                        | Not submitted                                               |
| AI features and MCP connectors                                                           | Settings > AI                   | Included usage quota                                        |
| Themes light/dark/system; languages                                                      | Settings                        | Dark verified on dashboard and transactions                 |
| Quick start guide                                                                        | Right panel                     | 3 of 20 complete                                            |
| Notifications                                                                            | Top bar                         | Goal-reached events                                         |

## Design observations (global)

- Layout: sidebar plus top bar plus content; cards with soft shadows and rounded corners; purple primary with green positive and red negative amounts.
- Density: dense data screens (transactions, budget, trackers) with small secondary text (about 11 to 12 px); contrast of grey secondary text on tinted backgrounds not measured (unverified).
- Truncation is the most frequent defect: dashboard Latest transactions, transactions table cells, budget line names and badges, "OVE..." label, flow diagram labels, "Investment projecti..." nav item, phone tag pills and transfer account names.
- Chart defects: duplicated x labels and clipped y labels on Balance trend; Average label overlapped by bars on Trends comparison; extreme percentage deltas in Pivot.
- Inconsistency: page H1 sizes and weights vary (Venture large, Investments light, Accounts/Loans medium); number formats mix compact `K` and `k`, full and compact amounts, "21,610.11 USD" vs "$21.61k", ISO dates vs "Dec 5" vs "3 Dec 2026" vs "Dec 3, 2026".
- Quick start panel squeezes content when open, and on phone its floating rocket badge overlaps content.
- Phone: no page-level horizontal overflow (scrollWidth 390 on every phone page checked); bottom bar has only 4 of 5 top-level destinations; hamburger has no accessible label (found by position, no aria-label); Cash flow card misaligned; Budget page ends in large blank area.
- Accessibility (partial): many icon-only buttons; some lack labels; faded "Create portfolio" gives no reason; focus rings, tap-target sizes, and contrast were not measured (unverified).
- Positives: consistent card system, working dark theme, payee logos, clear empty states (Views, Shared with me, Bank connections, Loan payments, Timeline), helpful inline explainers ("How budgeting works", "How goals work").
- Data oddities seen: dashboard net $151,449.68 vs net worth history $150,881.14; FIRE "Saved $90.9K" vs other totals; Eating Out tracker at 114%; -12.8% yearly net-worth change; $362 vs 2,117 - 1,756.

## Unverified / not reachable

- Phone shots not taken: settings pages, detail pages (account, portfolio, loan, venture deal, recurring), analytics net worth history / drivers / contributions / investment projection, add-transaction dialog, 404, dark theme on phone.
- Desktop shots not visually reviewed: most pages other than dashboard, accounts, loans, investments, venture, transactions, budget, trends, FIRE; design remarks for the rest are from text and structure.
- Screenshot file names: some desktop shots use `<page>-<name>-desktop.png` without a numeric index.
- Not opened: Add loan, Add deal, Add vehicle, Create portfolio (faded), Send feedback, "Manage platforms", Optimizations cards, goal/tracker/recurring creation forms, AI Models "Add model", AI Connectors (MCP) tab (its URL is unknown), Security > Password tab, General settings below "Show upcoming transactions".
- Not run: import, export, backup download/restore, wipe data, delete account, Logout, bank connection flow.
- Not reached: account Data connection and Sharing tabs, disabled "Analytics (soon)" account tab, "Account details" from the user menu, transaction detail drawer ("Open details"), non-table transaction list view settings, Pension chip marked "Soon" on the landing page.
- Not measured: contrast ratios, tap-target sizes, keyboard order, performance.
- Cause of the faded "Create portfolio" button, the Loan payoff date vs start+term, and numbers that differ across pages is unknown.
