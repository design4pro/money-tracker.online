# FIRE progress measures net worth, not portfolios

Status: accepted (2026-12-06). Question Q2 in `docs/plans/moneymatter-demo-parity.md`. Plan: `docs/plans/fire-widget.md`.

Investments and venture are cut (decision 2026-12-02, PARITY section 12), so there are no portfolios. We keep FIRE
anyway, and what it calls "Saved" is the user's **net worth** as `GLOSSARY.md` defines it: the own funds of the
accounts counted in statistics, at the end of today (UTC). It is the same figure the Net worth widget shows on the same
day, from the same rules as `dailyNetWorth` in `apps/api/src/lib/net-worth.ts`: `accountsWorthOn` there returns the per-account worth, and a test keeps its sum equal to `dailyNetWorth`.

Upstream's "Saved" is a different sum: from the last point of its net worth history it adds cash, credit card and
overdraft balances and investment portfolios, plus ventures, vehicles and loans only when the user switches each on.
That is why the demo's "Saved" matches neither its portfolios nor its net worth (task A3). We port the formulas, not
that basis.

- The projection grows the accounts with a positive own funds figure (assets) at the expected real return and keeps
  the negative ones (liabilities) fixed, as upstream does with its included buckets. Saved is assets minus
  liabilities, so it always equals net worth.
- There are no "include ventures, vehicles or loans" switches. Whatever later counts in net worth (vehicles or loans as
  accounts) counts in FIRE with no change here.
- Spending and the monthly contribution come from statistics (income and expense of real transactions that are not
  transfers and not excluded), the same figures as the Cash flow widget.

## Considered options

- **Drop FIRE.** Rejected by the user: the widget is useful without investments.
- **A "counts as invested" flag on accounts.** Rejected: it is a new setting that changes a figure, and a user who
  tracks savings in ordinary accounts would have to set it to see any progress.
- **Upstream's buckets with switches.** Rejected: two of the five buckets no longer exist, and the rest would make
  "Saved" one more figure that disagrees with net worth, the demo's main data defect.

## Consequences

- An API test asserts that FIRE's Saved equals the overview's `netWorth` on the same day.
- A change to the net worth definition changes FIRE too; that is intended.
- Cash is assumed to earn the expected return. The assumptions say so, and the user can lower the return.
