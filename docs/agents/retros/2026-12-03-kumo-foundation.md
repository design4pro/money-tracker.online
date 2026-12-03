# Restyle web and site to Kumo on shadcn with orange brand (PR #69)

- Outcome: merged (merge commit 5c9cf41, 22 commits, 74 files)
- Rounds: verifier 2 (PASS both times, a nit in round 2), ui-critic 2 (both FAIL; the owner approved the round 2
  fixes and the PR without a third review), CI 1 (green on the first run)
- Went well:
  - The planner checked Tailwind 4.3.5 behaviour with the repo's compiler before writing the plan and caught that a
    `--color-base` token breaks `text-base`, that runtime `var(--color-chart-N)` needs `@theme static`, and that
    `light-dark()` follows `color-scheme`, not `data-mode`.
  - The plan included a contrast table, and `test/tokens.test.ts` checks every pair in it, so the darker light-mode
    steps (subtle, warning, brand, placeholder) are enforced by a test, not by convention.
  - The plan found existing shadcn bugs (red 20% focus ring on destructive, orange `text-primary` links) and fixed
    them as part of the restyle.
  - Docs first (`DESIGN.md` before code) gave the implementer, designer and ui-critic one shared source of truth.
  - CI passed on the first run after a large diff (74 files).
- Went wrong:
  - Round 1: phone list rows lost their side padding once tables got a ringed surface. Cause: a shared component
    (`ui/table.tsx`) was restyled without checking every consumer at phone width.
  - Round 1: dark-mode chart axis text was 3.34:1. Cause: Recharts 3 writes an inline `fill` style, and the
    `chart.tsx` selector targeted the attribute, so it never matched; nobody inspected the rendered DOM.
  - Round 1: the new axe e2e test passed without ever seeing a chart. Causes: the test user had no base currency, so
    the dashboard rendered no charts, and axe skips SVG text anyway. The test did not assert that its target rendered.
  - Round 2: Recharts 3.11 `accessibilityLayer` and the Pie `rootTabIndex` made charts Tab stops with no focus
    indicator inside `role="img"`. Cause: the library's keyboard defaults were not checked, and round 1 of the
    ui-critic did not Tab through the charts, so a new class of finding appeared in round 2.
  - `pnpm dlx shadcn add` installed the npm packages `cn` and `next-themes` and wrote `import { cn } from "cn"`.
    Cause: the CLI's output was accepted without reviewing the `package.json` and import diff.
  - tailwind-merge dropped the new `text-caption` class when it sat next to a text colour class. Cause: custom theme
    utilities were added without registering them with `extendTailwindMerge` in `cn`.
  - The theme e2e colour probe had been comparing the wrong values without failing. Cause: browsers now report
    computed colours as `oklch()`, and the probe never had a check that it can fail.
  - The colour-rules test first missed bracketed colours and 8-digit hex, then flagged HTML entities like `&#8722;`.
    Cause: the regex was written without positive and negative fixtures.
  - The verifier skipped e2e because the ui-critic's dev server held the port and shared local D1. Cause: the two
    agents ran in parallel without assigned ports (the same port clash as the 2026-12-02 design pass).
  - The planner left an untracked plan file in the main checkout, and the designer wrote screenshots into
    `.playwright-mcp/` in the main checkout. Cause: agents wrote outside their own worktree.
  - Two review rounds, then the owner approved skipping a third, as in PR #67.
- Lessons:
  - lead: when verifier and ui-critic run in parallel, give each its own dev/e2e port in the brief, so neither skips
    e2e or tests the other's server.
  - lead: when round 2 fails only on small, targeted findings, send the fixes and ask the owner whether to skip a third
    round in one message, listing what was not re-reviewed.
  - planner: write the plan inside your own worktree, never in the main checkout.
  - implementer: after `shadcn add`, review the `package.json` and import diff; remove stray packages (`cn`,
    `next-themes`) and point imports at `@/lib/utils`.
  - implementer: when adding a custom Tailwind theme utility (`text-caption`), register it with tailwind-merge in `cn`
    and add a unit test that it survives next to a colour class.
  - designer: when restyling a shared `ui/` component, check every consumer at phone width in light and dark.
  - designer: style third-party SVG (Recharts) against its rendered DOM: check whether it sets inline styles, and Tab
    through it to check its keyboard defaults (`accessibilityLayer`, `tabIndex`).
  - designer: save screenshots under your own worktree (`.design-review/` or the scratchpad), never `.playwright-mcp/`
    in the main checkout.
  - tester: a test that probes rendered state (axe, computed colour) asserts that its target rendered and fails at
    least once against a known-bad value; axe skips SVG text, so check chart text contrast separately.
  - tester: give regex lint tests (colour rules) positive and negative fixtures: bracketed colours, 8-digit hex, HTML
    entities.
  - verifier: run the full checklist in round 1 so round 2 finds no new class of issue.
  - ui-critic: in round 1, Tab through every page, including charts and other third-party widgets, and check that
    each Tab stop has a visible focus ring.
