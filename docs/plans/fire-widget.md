# FIRE progress widget (roadmap 2.8, demo parity C7)

Branch `feat/fire-widget` from `origin/develop`, PR into `develop`. Opus: money arithmetic.

## Goal

A dashboard widget that tells the user how far their net worth is from financial independence: a radial chart with
the progress percentage in its centre, the time to FIRE, and a table of the figures behind it. It works with no setup
(everything derives from the ledger) and the user can adjust the assumptions in a sheet.

## Decisions carried over

- **Q2 (user, 2026-12-06): keep FIRE; "Saved" is net worth, not portfolios.** Recorded in ADR-0006.
- FIRE inputs are a preference key `fire` (ADR-0005 names them): no migration, no `LedgerDO` write. They change only
  the projection, never a balance, net worth or statistics.
- Money is TEXT decimals with big.js (ADR-0002). Rates are plain numbers; a growth factor such as
  `(1 + real)^(1/12)` is computed as a number and brought in with `new Big(x.toPrecision(15))`, since big.js has no
  fractional powers. Amounts never become numbers; each simulated month is rounded to 18 places.
- Formulas are new code written from upstream `packages/frontend/src/composable/fire/*` as a spec; files carry the
  notice `// Formulas follow MoneyMatter's FIRE planner (AGPL-3.0, see NOTICE.md).`
- Tax rate widget: not included (roadmap: owner's request only).

## Dependencies on `develop`

| Task                             | State on develop                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| C3 balance history, net worth    | Done: `GET /analytics/balance-history`, `dailyNetWorth`; overview `netWorth` is the glossary definition |
| C5 preferences                   | Done: `GET/PATCH /settings/preferences`, `PREFERENCE_KEYS` in `@mt/shared/preferences`                  |
| Cash flow by month               | Done: `countedTransactions` in `apps/api/src/lib/stats.ts`                                              |
| C6 Customize                     | Done: `DASHBOARD_WIDGETS`, `DASHBOARD_LAYOUT`; new widgets show at the end of a saved layout            |
| A3 FIRE spec note                | **Missing; in scope here** (section "Formula spec"). Loan payoff and goals pace stay open in A3         |
| `fire` preference, FIRE endpoint | Missing; steps 1 to 3                                                                                   |

Nothing has to land first.

## Formula spec (A3, FIRE part)

Upstream acceptance: `fire-math.spec.ts`, `derive-fire-seed.spec.ts`, `build-fire-plan.spec.ts`, `fire-display.spec.ts`.

- **Seed window:** the 12 complete months before the current month (UTC), starting at the first month with any income
  or expense. Fewer than 3 months: no automatic spending.
- **Annual spending** = mean monthly expense × 12; none when ≤ 0. **Monthly contribution** = max(0, mean monthly net);
  a negative mean raises the warning `contribution-clamped`.
- **Real return** = (1 + return%) / (1 + inflation%) − 1; ≤ 0 raises `return-below-inflation`.
- **FIRE number** (regular) = spending / withdrawal rate; lean × 0.7, fat × 1.5. The target is the chosen type.
- **Progress** = max(0, saved) / target, shown floored to 0.1 % and capped at 99.9 % until reached.
- **Projection:** month by month for 600 months, assets × monthly factor + contribution; a threshold is hit when
  assets − liabilities ≥ it. Milestones at 25, 50, 75 and 100 % of the target.
- **Reached:** saved ≥ target; supports saved × rate / 12 a month. **Unreachable:** no hit in 600 months; show the
  contribution that reaches the target in 240 months.
- **Age at FIRE** (only with a birth year) = year + (month + 0.5) / 12 − (birth year + 0.5), floored.

## Widget table (what the list shows)

| Row                | Figure                                                       | Source                                          |
| ------------------ | ------------------------------------------------------------ | ----------------------------------------------- |
| Saved (net worth)  | Net worth today; equals the Net worth widget                 | `dailyNetWorth`, accounts counted in statistics |
| {Type} FIRE number | Target at {rate} % withdrawal                                | spending / rate × type multiplier               |
| Time to FIRE       | "{y} yr {m} mo · {Mon yyyy}", "· at {age}" with a birth year | projection                                      |
| Next milestone     | "{pct} % · {Mon yyyy}"                                       | projection                                      |
| Annual spending    | "Average of {n} months × 12"                                 | statistics expense                              |
| Monthly saving     | "Average of {n} months"                                      | statistics net                                  |

The ring's centre shows the progress percentage. States: no accounts → empty state with a link to Accounts; under
3 months → "FIRE needs 3 months of income and expenses"; reached → "Regular FIRE reached", supported monthly income;
unreachable → the required monthly saving. The figures are as of today whatever month the dashboard shows. While
amounts are hidden, amounts, the ring and the percentage hide as the Meter bars do; the time to FIRE stays.

## Steps

1. **Preference and glossary.** `packages/shared/src/fire.ts` (new, exported as `@mt/shared/fire`): `fireAssumptions`
   strict zod object, every field optional: `withdrawalRatePct` 1..10 (default 4), `expectedReturnPct` −10..30 (8),
   `inflationPct` 0..30 (3), `targetType` lean|regular|fat (regular), `birthYear` 1900..2100; `resolveFireAssumptions`
   fills defaults. Add `fire` to `PREFERENCE_KEYS` and `PREFERENCE_DEFAULTS` (null) in `preferences.ts`. `GLOSSARY.md`:
   FIRE number, FIRE progress, Saved (FIRE).
2. **Plan builder.** `packages/shared/src/fire.ts`: `buildFirePlan({ assets, liabilities, months, assumptions, today })`
   → `FireDto` (amounts as strings; status `no-data` | `needs-spending` | `ready` | `reached` | `unreachable`; target,
   progressPct, eta, nextMilestone, milestones, reached, unreachable, warnings, monthsUsed). Shared so the F5 page can
   recompute live later. Pure, no I/O.
3. **Endpoint.** `apps/api/src/lib/net-worth.ts`: `accountsWorthOn(accounts, balances, day, subtract)` per account,
   summing to `dailyNetWorth`. `apps/api/src/routes/fire.ts`: `GET /analytics/fire` reads base currency, the credit
   limit setting, accounts counted in statistics, balances, `countedTransactions` for the seed window and the `fire`
   preference; splits own funds into assets and liabilities; returns `buildFirePlan`. Register in `app.ts`.
4. **Widget.** `server/api.ts` `getFireFn`; `routes/_app/dashboard.tsx` loads it with `.catch(() => null)` (error state
   on failure); `components/dashboard/fire-widget.tsx` (shadcn Chart RadialBarChart with Text, Table); `'fire'` in
   `lib/dashboard-layout.ts` (title "FIRE progress", before Balance trend) and a tuned place in `dashboard-grid.tsx`
   (the designer picks it; update the grid comment); wire in `dashboard-view.tsx`.
5. **Assumptions sheet.** `components/dashboard/fire-assumptions.tsx`: a Sheet from the widget's header button with the
   five fields (Field, Input, ToggleGroup for the type), Save PATCHes `fire`, Reset sends `null`; keyboard operable.
6. **Docs.** PARITY section 11 rows (dashboard widgets, user preferences: FIRE done), roadmap 2.8 done, demo parity C7.

## Tests (write each red first)

- **Step 1** `packages/shared/test/preferences.test.ts`: `fire` accepts its bounds and refuses out-of-range values and
  unknown fields; a bad stored `fire` reads as null and keeps the other keys; the 16 KB bound test includes it.
  `apps/api/test/preferences.test.ts`: PATCH with a bad `fire` → 422, `null` resets it.
- **Step 2** `packages/shared/test/fire.test.ts`, cases from the upstream specs: real return 8/3 → 4.854 %; target
  for 40 000 at 4 % = 1 000 000, lean 700 000, fat 1 500 000; 2 months → `needs-spending`; negative net → contribution
  0 plus `contribution-clamped`; progress floors to 99.9 below target and 100 at it; saved ≥ target → `reached` with
  monthly income; zero contribution and return ≤ 0 → `unreachable` with the 240-month figure; negative net worth with
  liabilities kept fixed; zero-rate branch of the required contribution; age only with a birth year; no float in any
  amount (results are decimal strings that round-trip through Big).
- **Step 3** `apps/api/test/fire.test.ts` (workers pool), the main seam: Saved equals `/analytics/overview` `netWorth`
  with several currencies, a card with a credit limit and the setting on and off; excluded accounts, transfers,
  planned and excluded transactions do not count; the current month is outside the window; the `fire` preference
  changes the target; another user's data never shows; empty user → `no-data`. `net-worth.test.ts`:
  `accountsWorthOn` sums to `dailyNetWorth`.
- **Step 4** `apps/web/test/fire-widget.test.tsx`: table rows per state, hidden amounts. `apps/web/e2e/fire-widget.spec.ts`:
  seeded 4 months shows the ring, Saved equal to the Net worth widget, the table; empty and error states; 375 and 1280,
  light and dark, axe. Update the widget counts 10 → 11 in `dashboard-layout.spec.ts` and `dashboard-customize.spec.ts`.
- **Step 5** e2e: change the withdrawal rate, the FIRE number updates after Save and on reload; Reset restores 4 %.

## Out of scope

The F5 FIRE page (projection chart, range band, lean/fat/barista/coast chips, pace vs a month a year ago), spending
overrides and amount overrides (they need a rule for base currency change), excluded spending categories, preference
history snapshots, the tax rate widget.

## Open question (not blocking)

Step 5 is separable: keep the Assumptions sheet here (recommended, else the `fire` preference has no editor), or move
it to F5.
