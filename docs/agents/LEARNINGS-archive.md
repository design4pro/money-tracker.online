# Learnings archive

Lessons moved out of `LEARNINGS.md`, in its format plus a closing status: addressed, covered by a file or check, or
stale after a retro (`.claude/skills/agent-docs/SKILL.md`). A retro that sees one again moves it back to active.

## lead

- `lead/doc-invariants-in-brief` Briefs for status or priority doc edits state the doc's invariants (statuses only from the legend, summary priority = highest open row, PARITY.md and roadmap agree), not only the rows to change. (2026-12-03-parity-refresh) Addressed in `chore/agent-workflow-v2`.
- `lead/third-round-ask` When round 2 fails only on small, targeted findings, send the fixes and ask the owner in one message whether to skip a third round, listing what was not re-reviewed. (2026-12-03-parity-refresh, 2026-12-03-kumo-foundation) Addressed in #72.
- `lead/two-round-limit` When the two-round limit stops a PR, record the user's choice and propose a recalibrated rule. (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105) Addressed in #105.
- `lead/reviewer-ports` When verifier and ui-critic run in parallel, assign each its own dev and e2e port in the brief, so neither skips e2e or tests the other's server. (2026-12-03-kumo-foundation) Addressed in #72.
- `lead/reviewer-worktrees` Give every reviewer in a brief its own worktree path, `scratchpad/wt-<role>-<tag>`; reviewers use only worktrees they created and never run `review-env up` in, edit or remove another agent's. (2026-12-03-transfer-edit, 2026-12-04-staging-batch-93-99) Addressed in #105.
- `lead/capture-moneymatter-demo` Before planning UI that mirrors moneymatter, capture the live moneymatter.app demo in headless Playwright and link the screenshots in the brief. (2026-12-03-transfer-edit) Stale after 2026-12-03-transfer-edit.
- `lead/flake-investigation` When the same test flakes in CI a second time, open an investigation task instead of re-running it again. (2026-12-03-test-speed-and-hydration) Addressed in #99.
- `lead/hook-is-guardrail` Treat `.claude/hooks/guard.mjs` as a guardrail, not a boundary: one review round per hook change, then merge with known limits written down; real protection is GitHub rulesets. (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `lead/force-after-base-merge` After merging the base branch into a PR branch, the gate in the brief runs with `--force` so no result is a turbo cache hit from another checkout. (2026-12-04-staging-batch-93-99) Addressed in #105.
- `lead/no-relayed-approval` Never relay the user's approval to another agent for a merge or deploy; ask the user, or use the gated `staging` merge. (2026-12-04-staging-batch-93-99) Addressed in #104.
- `lead/stop-after-resume` After resuming agents that a usage limit cut off, have each stop the servers and worktrees it started (`review-env down`, `lsof -i :<port>`) before continuing. (2026-12-04-staging-batch-101-105) Addressed in `chore/agent-workflow-v2`.
- `lead/route-by-paths` Route each task by the paths it changes: the improver edits only `.claude/` and `docs/agents/`; code and config files (including `.impeccable/`) go to the implementer. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `lead/main-checkout-level` Agent definitions and hooks load from the main checkout: at session start and after every merge, check it is on `staging` and fast-forwarded to `origin/staging` (`git -C <main> status -sb`). (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `lead/one-merger` Name one merger per PR: if the user merges (hard stop, or they said so), do not send the deployer; the deployer re-checks `gh pr view <n> --json state` right before a gated merge. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `lead/review-late-commits` A commit after the last PASS gets a diff-only verifier check before merge; listing it as unreviewed in the PR body is not enough. (2026-12-04-staging-batch-113-115) Addressed in `chore/agent-lessons-116`.
- `lead/tool-steps-from-skill` Write tool steps in a brief from the tool's current `SKILL.md`: `review-env up` creates the reviewer's worktree and refuses one it did not create, so never brief `git worktree add` first. (2026-12-04-staging-batch-113-115) Addressed in `chore/agent-lessons-116`.

## planner

- `planner/masking-tells` Shaping a masking or privacy feature: list every non-figure tell (status words, colours, progress bars, empty lines, layout height) and get the owner's decision on each before building. (2026-12-03-sidebar) Covered by `docs/agents/templates/spec.md`.
- `planner/single-source-doc` A new doc that repeats another's data (roadmap vs PARITY.md priorities) names one as the source, or lists the fields that must match. (2026-12-03-parity-refresh) Stale after 2026-12-03-parity-refresh.
- `planner/plan-in-worktree` Write the plan inside your own worktree, never in the main checkout. (2026-12-03-kumo-foundation) Covered by `.claude/agents/planner.md:9`.
- `planner/seed-shown-fields` When a feature shows a field (payee, tags, notes), the plan's review and e2e seed set it on the rows the feature shows, with extreme values (long and many tags), from step 0. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `planner/format-with-oxfmt` Format docs with `pnpm format` (oxfmt) and run `pnpm format:check`, never Prettier; applies to every agent that edits docs. (2026-12-03-test-speed-and-hydration) Addressed in `chore/agent-workflow-v2`.
- `planner/worktree-before-push` Run `git worktree list` before pushing; if another worktree holds the branch, push from it or from a new branch, never a detached tip; applies to every agent that pushes. (2026-12-03-test-speed-and-hydration) Addressed in `chore/agent-workflow-v2`.

## designer

- `designer/own-port` Run the app on its own port and add that origin to the local `TRUSTED_ORIGINS`; 5173 is often another session's. (pre-retro: design pass 2026-12-02) Addressed in #72.
- `designer/shift-on-every-control` Measure layout shift for every control that shows, hides or resizes content on every changed screen, and check every consumer of a changed shared component at phone width in light and dark. (2026-12-03-kumo-foundation, 2026-12-03-sidebar, 2026-12-04-staging-batch-113-115) Addressed in `chore/agent-lessons-116`.
- `designer/style-svg-rendered-dom` Style third-party SVG (Recharts) against its rendered DOM (inline styles beat attribute selectors) and Tab through it to catch keyboard defaults (`accessibilityLayer`, `tabIndex`). (2026-12-03-kumo-foundation) Covered by `check:keyboard`.
- `designer/linux-pixel-geometry` Geometry that must fit to the pixel is checked in the Linux Playwright image or CI before handover: Linux Chromium rounds glyph advances to whole pixels; applies to tester too. (2026-12-04-staging-batch-93-99) Addressed in `chore/agent-workflow-v2`.
- `designer/screenshots-in-worktree` Save screenshots under your own worktree (`.design-review/` or the scratchpad), never `.playwright-mcp/` in the main checkout. (2026-12-03-kumo-foundation) Covered by `.claude/skills/agent-handoff/SKILL.md:32`.
- `designer/extreme-content` Before handover, try extreme content: long unbreakable notes, many and long tags, cross-currency transfers, account-filtered and trash views, at phone width; skeletons match the loaded field count. (2026-12-03-transfer-edit, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `designer/no-secret-print` Never print `.dev.vars` or other secret files; list key names only; applies to every agent. (2026-12-03-transfer-edit) Addressed in `chore/agent-workflow-v2`.
- `designer/legacy-hook-findings` The design stop hook flags `legacy/moneymatter/` files although `ignoreFiles` lists them; note those findings as covered and add no per-file `ignoreValues`. (2026-12-03-transfer-edit, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.

## implementer

- `implementer/recheck-parity-docs` After editing PARITY.md or the roadmap, re-check the whole file: statuses only from the legend, summary rows match detail rows, priorities match across both docs, ASCII only. (2026-12-03-parity-refresh) Addressed in `chore/agent-workflow-v2`.
- `implementer/astro-churn` `pnpm typecheck` regenerates `apps/site/.astro/*`, which then fails `format:check`; run `pnpm format` before the gate, never commit unrelated `.astro` churn. (pre-retro: design pass 2026-12-02) Covered by `.claude/agents/implementer.md:29`.
- `implementer/shadcn-add-diff` After `shadcn add`, review the `package.json` and import diff: drop stray packages (`cn`, `next-themes`) and point imports at `@/lib/utils`. (2026-12-03-kumo-foundation) Stale after 2026-12-03-kumo-foundation.
- `implementer/tailwind-merge-utility` A new custom Tailwind theme utility (`text-caption`) gets registered with tailwind-merge in `cn`, plus a unit test that it survives next to a colour class. (2026-12-03-kumo-foundation) Stale after 2026-12-03-kumo-foundation.
- `implementer/timezone-render` Server-rendered dates cover every time zone or wait for hydration: placeholders for UTC, -12h and +14h under the local value (`LocalDateTime`), server labels only for what holds in every zone, "today" and "overdue" on the client. (2026-12-03-test-speed-and-hydration, 2026-12-04-staging-batch-93-99) Addressed in #105.
- `implementer/money-exact-input` A figure drawn over an input shows exactly what the input holds: the input's real value, or a controlled input with `autoComplete="off"` (Firefox restores values without `onChange`), and no rounding (`Money exact`); applies to designer too. (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105) Addressed in `chore/agent-lessons-112`.
- `implementer/api-error-codes` An API error the web branches on carries a machine-readable code; the web never parses English message text. (2026-12-04-staging-batch-113-115) Covered by `tools/oxlint/README.md`.

## tester

- `tester/e2e-own-port` Run e2e with `E2E_PORT=<port> pnpm -F @mt/web e2e` on your own port (in `TRUSTED_ORIGINS`); `reuseExistingServer` would otherwise test another session's code. (pre-retro: design pass 2026-12-02, 2026-12-03-kumo-foundation) Addressed in #72.
- `tester/stale-node-modules` "Cannot find module" or "Failed to resolve import" for a package that is in `pnpm-lock.yaml` means a stale local `node_modules`, not a code bug: run `pnpm install --frozen-lockfile --force` and re-run before reporting. (pre-retro: setup PR #53) Covered by `.claude/skills/dev-port/SKILL.md:28`.
- `tester/probe-fails-once` A test that probes rendered state (axe, computed colour) asserts its target rendered and is seen failing once on a known-bad value; axe skips SVG text, so check chart text contrast separately. (2026-12-03-kumo-foundation) Covered by `check:keyboard`.
- `tester/toggle-shift-e2e` A "nothing moves on toggle" rule gets an e2e test from the start that measures boxes before and after the toggle at 375, 768 and desktop widths. (2026-12-03-sidebar) Addressed in `chore/agent-workflow-v2`.
- `tester/e2e-spec-paths` Run part of the e2e suite with `E2E_PORT=<port> pnpm -F @mt/web e2e e2e/<name>.spec.ts`: file paths, no `--`, no bare words, never without `E2E_PORT`, never in the main checkout; applies to every agent that runs e2e. (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105) Addressed in #108.
- `tester/static-guard-cases` Regex lint tests and static source guards list the cases to catch and to ignore first, each with a fixture; a check that mirrors a tool's parser uses the tool's own resolver or an allowlist, never a growing denylist; applies to implementer too. (2026-12-03-kumo-foundation, 2026-12-03-test-speed-and-hydration, 2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `tester/test-under-timeout` Keep every test well under its timeout for CI runners about 2x slower: shared setup in `beforeAll` instead of a higher `testTimeout`, and one page or surface per e2e test with data seeded through `/api`. (2026-12-03-agent-team-and-deploy-fix, 2026-12-03-transfer-edit, 2026-12-03-a11y-split) Addressed in #80.
- `tester/slow-tests-under-budget` Bring the e2e and API tests already over the time budget (a third of the timeout) under it, slowest first. (2026-12-03-full-width) Addressed in #90.
- `tester/ci-job-budget` When a CI job's run time passes two-thirds of its `timeout-minutes`, report it and split or speed up the job before raising the limit. (2026-12-04-staging-batch-113-115) Addressed in `chore/agent-workflow-v2`.
- `tester/pr-state-before-push` Before pushing a fix to a PR branch, check `gh pr view <n> --json state`; if it is not open, branch from `origin/staging` and open a new PR; applies to every agent that pushes. (2026-12-03-a11y-split, 2026-12-04-staging-batch-101-105) Addressed in #107.
- `tester/direct-worker-fetch` API tests call the Worker through the direct `worker.fetch` helper in `apps/api/test/helpers.ts`, never `SELF.fetch` (it slows with every call in a file); test `waitUntil` races separately, because the helper waits for them. (2026-12-03-test-speed-and-hydration) Covered by `tools/oxlint/README.md`.

## verifier

- `verifier/full-checklist-round-1` Run the full checklist in round 1 so round 2 finds no new class of issue. (2026-12-03-parity-refresh, 2026-12-03-kumo-foundation) Addressed in #72.
- `verifier/free-port-e2e` When another agent's dev server holds the port, run e2e on a free one instead of skipping it, and stop every server you started before you finish; applies to tester, designer and ui-critic too. (2026-12-03-kumo-foundation, 2026-12-03-test-speed-and-hydration) Addressed in #94.
- `verifier/workflow-lines` When a diff or a conflict resolution touches `.github/workflows/`, read every changed `uses:` and `run:` line and check the action references; PR CI does not run the deploy workflows. (2026-12-03-agent-team-and-deploy-fix, 2026-12-03-transfer-edit) Addressed in `chore/agent-workflow-v2`.
- `verifier/retry-is-finding` Treat a new retry or longer wait in a test diff as a finding until its cause is shown; prove a suspected cause by reverting it and re-measuring. (2026-12-03-test-speed-and-hydration) Addressed in `chore/agent-workflow-v2`.
- `verifier/seed-from-own-worktree` Run `review-env` and its seed from your own worktree on the PR branch, never the main checkout, which seeds with `staging`'s data script; applies to every reviewer. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.

## ui-critic

- `ui-critic/sign-up-trusted-origin` Sign up through the UI on a port listed in `TRUSTED_ORIGINS` instead of forging the origin; there are no exchange rates in local D1, so remove any test rates you insert. (pre-retro: design pass 2026-12-02) Addressed in `chore/agents-token-budget`.
- `ui-critic/tab-every-page` In round 1, Tab through every page, including charts and other third-party widgets, and check that each Tab stop shows a focus ring. (2026-12-03-kumo-foundation) Addressed in #72.
- `ui-critic/extreme-content` In round 1, test extreme content at phone width, and loading placeholders against the loaded layout; seed your own data when the shared seed lacks a field. (2026-12-03-transfer-edit, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- `ui-critic/headless-only` Run browser checks in headless Playwright, never the in-app browser pane or Claude in Chrome unless the user wants to watch; applies to designer and tester too. (pre-retro: user request 2026-12-03, 2026-12-03-transfer-edit) Addressed in #75.
- `ui-critic/wide-widths` Check every changed page at 1920 and 2560 wide as well as phone and 1440; applies to designer too. (2026-12-03-full-width) Addressed in `chore/agent-workflow-v2`.
- `ui-critic/scratchpad-findings` On long reviews, append findings to a scratchpad file as you go so a run cut off by a usage limit can resume; applies to verifier and designer too. (2026-12-03-sidebar) Addressed in `chore/agent-workflow-v2`.
- `ui-critic/axe-wcag21a` Run axe with the `wcag21a` tag; it catches `label-content-name-mismatch`. (2026-12-03-sidebar) Addressed in #84.

## deployer

- `deployer/watch-staging-deploy` After every merge to `staging`, watch the "Deploy staging" run to the end and report a failure to the lead straight away. (2026-12-03-agent-team-and-deploy-fix, 2026-12-03-transfer-edit) Covered by `.claude/agents/deployer.md:34`.
