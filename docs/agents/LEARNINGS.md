# Learnings

Lessons from retrospectives, grouped by the agent they apply to. One line each, ending with the retro files that
reported it. `improver` acts on lessons with two or more retros.

## lead

- Briefs for status/priority doc edits state the doc's invariants (statuses only from the legend, summary priority = highest open row, PARITY.md and roadmap agree), not only the rows to change. (2026-12-03-parity-refresh)
- When round 2 fails only on small, targeted findings, send the fixes and ask the owner in one message whether to skip a third round, listing what was not re-reviewed. (2026-12-03-parity-refresh, 2026-12-03-kumo-foundation)
- When verifier and ui-critic run in parallel, assign each its own dev/e2e port in the brief so neither skips e2e or tests the other's server. (2026-12-03-kumo-foundation)

## researcher

## planner

- A new doc that repeats another's data (roadmap vs PARITY.md priorities) names one as the source, or lists the fields that must match. (2026-12-03-parity-refresh)
- Write the plan inside your own worktree, never in the main checkout. (2026-12-03-kumo-foundation)

## porter

## implementer

- After editing PARITY.md or the roadmap, re-check the whole file: statuses only from the legend, summary rows match detail rows, priorities match across both docs, ASCII only. (2026-12-03-parity-refresh)

- `pnpm typecheck` regenerates `apps/site/.astro/*`, which then fails `format:check`; run `pnpm format` before the gate, never commit unrelated `.astro` churn. (design pass, 2026-12-02)
- After `shadcn add`, review the `package.json` and import diff: drop stray packages (`cn`, `next-themes`) and point imports at `@/lib/utils`. (2026-12-03-kumo-foundation)
- A new custom Tailwind theme utility (`text-caption`) gets registered with tailwind-merge in `cn`, plus a unit test that it survives next to a colour class. (2026-12-03-kumo-foundation)

## designer

- Run the app on its own port (`pnpm -F @mt/web dev --port 518x --strictPort`) and add that origin to the local `apps/api/.dev.vars` `TRUSTED_ORIGINS`; 5173 is often another session's. (design pass, 2026-12-02)
- Restyling a shared `ui/` component: check every consumer at phone width in light and dark. (2026-12-03-kumo-foundation)
- Style third-party SVG (Recharts) against its rendered DOM (inline styles beat attribute selectors) and Tab through it to catch keyboard defaults (`accessibilityLayer`, `tabIndex`). (2026-12-03-kumo-foundation)
- Save screenshots under your own worktree (`.design-review/` or the scratchpad), never `.playwright-mcp/` in the main checkout. (2026-12-03-kumo-foundation)

## tester

- When 5173 is taken, run e2e with `E2E_PORT=<port> pnpm -F @mt/web e2e` (port in `TRUSTED_ORIGINS`); `reuseExistingServer` would otherwise test another session's code. `auth.spec.ts` "without email or OAuth secrets" fails whenever the local `.dev.vars` has those secrets. (design pass, 2026-12-02; 2026-12-03-kumo-foundation)

- "Cannot find module" / "Failed to resolve import" for a package that is in `pnpm-lock.yaml` means a stale local
  `node_modules`, not a code bug: run `pnpm install --frozen-lockfile --force` and re-run before reporting. (setup PR #53)
- A test that probes rendered state (axe, computed colour) asserts its target rendered and is seen failing once on a known-bad value; axe skips SVG text, so check chart text contrast separately. (2026-12-03-kumo-foundation)
- Regex lint tests (colour rules) get positive and negative fixtures: bracketed colours, 8-digit hex, HTML entities. (2026-12-03-kumo-foundation)

## verifier

- Run the full checklist in round 1 so round 2 finds no new class of issue (docs: legend terms, summary vs detail, cross-doc agreement, claims backed by code; UI: keyboard and focus on every widget). (2026-12-03-parity-refresh, 2026-12-03-kumo-foundation)
- When another agent's dev server holds the port, run e2e on a free one (`E2E_PORT=<port>`, listed in `TRUSTED_ORIGINS`) instead of skipping it. (2026-12-03-kumo-foundation)

## ui-critic

- Sign up through the UI on a port listed in `TRUSTED_ORIGINS` instead of forging the origin; there are no exchange rates in local D1, so remove any test rates you insert. (design pass, 2026-12-02)
- In round 1, Tab through every page, including charts and other third-party widgets, and check that each Tab stop shows a focus ring. (2026-12-03-kumo-foundation)

## deployer
