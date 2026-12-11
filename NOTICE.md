# NOTICE

money-tracker.online is a modified version of **MoneyMatter**
(https://github.com/letehaha/moneymatter), Copyright (C) 2025 Dmytro Svyrydenko
and MoneyMatter contributors, licensed under the GNU Affero General Public
License v3.0 (AGPL-3.0-only). See [LICENSE](./LICENSE) and
[LICENSING.md](./LICENSING.md).

## Origin of this code

- Upstream commit: `ddbec6b154d2aa97871ff1ea945288badcb9984e` (2026-12-01),
  which is after the AGPL relicensing commit `1befaf9a3` (April 2026).
- This repository starts from a snapshot of that commit. Upstream history is
  intentionally NOT included, because history before the relicensing is under
  CC BY-NC-SA 4.0.

## Modifications

Modified from 2026-12-01 onward by the money-tracker.online contributors.
The upstream snapshot lives unmodified in `legacy/moneymatter/` and is the porting source; new code is under `apps/`, `packages/` and `spikes/`.
Initial snapshot changes: `packages/landing` and `packages/docs` (MoneyMatter
marketing site and documentation, including branding and media) were not
imported. Further changes (Cloudflare port, removal of bank integrations,
billing and UI rewrite) are recorded in the git history of this repository.

## Ported rules

The report range buckets (`packages/shared/src/report-range.ts`: ISO weeks, bucket keys and labels, first and last
bucket clamped to the range) follow MoneyMatter's stats reports.

The money flow builder (`packages/shared/src/money-flow.ts`: root categories, the rest of a side and anything under
1 % of it folded into Other, a single leftover kept as it is, a shortfall shown as coming from savings) follows
`packages/frontend/src/pages/analytics/subpages/cash-flow/utils/build-money-flow.ts`.

The pivot report rows (`apps/api/src/lib/pivot.ts`: category rows rolled up to their root, subcategory rows as a
parent per root with its children, split shares on category rows and whole transactions on payee and tag rows, a
transaction counted under each of its tags, residual rows, empty rows left out, largest total first) follow
`packages/backend/src/services/stats/get-pivot/`.

The pivot table's views (`apps/web/src/lib/pivot-report.ts`: sorting with subcategories kept under their parent, a
heatmap measured against the largest top-level row of each column, the change against the previous column) follow
`packages/frontend/src/pages/analytics/subpages/pivot-report/composables/pivot-derivations.ts`.

The Analytics range presets (`apps/web/src/lib/report-range.ts`: last 3, 6 and 12 months as whole months ending with
the current one, this year to today, the previous year, all time from the first day with figures) follow
`packages/frontend/src/pages/analytics/subpages/cash-flow/components/period-selector.vue`.

The order of the dashboard Trackers widget's rows (`apps/web/src/lib/tracker-status.ts`) follows
`packages/frontend/src/components/widgets/trackers-widget/tracker-rows.ts`.

The split of net worth into assets and liabilities (`apps/api/src/lib/net-worth.ts`), where a loan account is always a
liability and any other account only while it is below zero, follows
`packages/shared/src/types/stats/net-worth.ts`.

The dashboard Assets and liabilities widget (`apps/web/src/lib/assets-liabilities.ts`: each side's parts listed largest
first, only those above zero, with their share of the side) follows
`packages/frontend/src/components/widgets/assets-liabilities-widget/helpers.ts`.

`packages/shared/src/recurring-candidates.ts` ports the rules of MoneyMatter's subscription candidate detection
(`services/subscriptions/detect-candidates.ts` and `detect-candidates-utils.ts`): note normalisation, grouping, the
amount and interval spread limits, the confidence score, the fixed-day and median-gap cadences and the fuzzy name
match. Its tests restate upstream's unit cases.

## Trademarks and branding

The names "MoneyMatter" and its logos are not licensed for use by this project
and will be replaced.

## Source availability (AGPL section 13)

Users interacting with a hosted instance of this software must be offered its
corresponding source: https://github.com/design4pro/money-tracker.online

## Fonts

The web app self-hosts Inter, Sora and JetBrains Mono through the `@fontsource-variable/*`
packages. All three are licensed under the SIL Open Font License 1.1.

## Kumo

The design tokens (`apps/web/src/tokens.css`), chart palettes and several component styles (surface layering, the
layered card, zebra tables, control sizes, transition timing) follow Kumo, Cloudflare's design system
(https://github.com/cloudflare/kumo, package `@cloudflare/kumo` 2.19.1). No Kumo code is a dependency; values and
class patterns were copied and adapted. Kumo is licensed under the MIT License:

MIT License

Copyright (c) 2026 Cloudflare, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice (including the next paragraph) shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
