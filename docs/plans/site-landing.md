# Phase 3: landing page and demo mode

Spec: https://github.com/design4pro/money-tracker.online/issues/166 (label `ready-for-agent`). Integration branch:
`feat/site-landing`; slice branches are cut from it and PR into it.

Sources: `docs/plans/moneymatter-gap-roadmap.md` (Ground rules, UI, Phase 3 items 9-12),
`docs/plans/moneymatter-demo-parity.md` (A4, section I, risks), `docs/research/moneymatter-demo-audit.md`,
`PRODUCT.md`, `DESIGN.md`, ADR-0001, ADR-0002, ADR-0004, PARITY sections 1, 13, 15, 17.

## State on `develop` (2026-12-06)

- Phase 1 and Phase 2 are merged (#69, #76, #111, #118, #160, #161, #163, #164, #165). The dashboard has every widget
  the feature sections need, so screenshots are not blocked by app work.
- What is missing for screenshots and the demo is sample data: demo-parity task A4 was never built. It is slice 2.
- The site's hero badges and meta description advertise an "MCP server"; PARITY 15 lists MCP as Missing (Q6).
- The repository has 0 stars, 0 forks and no release (Q7).

## Slices

| #   | Slice                                              | Roadmap      | Depends on           |
| --- | -------------------------------------------------- | ------------ | -------------------- |
| 1   | Hero ("Try free"), final CTA, footer columns       | 9            | none (Q8 for copy)   |
| 2   | Sample-data fixture through `LedgerDO`             | demo-parity A4 | none               |
| 3   | Feature sections with scripted screenshots         | 10           | 2                    |
| 4   | MCP, open source with build-time figures, FAQ      | 11           | Q6, Q7               |
| 5   | `POST /api/demo`, D1 flag, alarm removal, sweep    | 12           | 2, Q1-Q5             |
| 6   | Web `/demo` route, banner, refused controls        | 12           | 5                    |
| 7   | Site demo section and "View live demo"             | 12           | 5, 6, owner enables  |

## Decisions carried over (not open)

- Demo mode is one temporary account per visitor, removed after 4 hours by a `LedgerDO` alarm (roadmap 12; settles
  demo-parity Q1 as option C). MCP, sharing and billing are refused for demo accounts.
- Money as TEXT decimals with big.js; ledger writes only through `LedgerDO`; D1 changes with a migration; English
  strings; shadcn only with the shared Kumo tokens; orange, Sora, Inter.
- Pricing and testimonials (roadmap 13) are out of scope.

## Design choices made in the spec (two-way, change freely)

- The fixture is a generator that returns the restore document shape and is applied by a new
  `LedgerDO.seedSampleData`, reusing the atomic restore statements.
- `LedgerDO`'s single alarm becomes a scheduler for the earliest of demo expiry and the next revalue run; this
  extends ADR-0004 and gets its own short ADR with slice 5.
- "View live demo" links to the web app's `/demo` route, which POSTs `/api/demo` from the app's origin.
- Base currency change stays allowed in a demo; export stays allowed; restore, identity changes and account deletion
  by email are refused.

## Open questions for the user

See the issue, section "Open questions". One-way doors: Q1 (D1 flag column), Q2 (how the demo session is created),
Q3 (demo accounts in the production D1). Product calls: Q4 (sign-up discards the demo), Q5 (rate limit, cap,
Turnstile), Q6 (MCP copy), Q7 (repository figures), Q8 (orange primary, privacy page).
