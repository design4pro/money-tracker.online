# Transfer edit and permanent delete (PR #70), headless agent browser (PR #75)

- Outcome: both merged into `staging` (#70 as b7306b8, #75 as 3e3c2b4). The "Deploy staging" runs for both merges
  were still running when this retro was written.
- Rounds: verifier not reported in the brief; design review 5 (4 FAIL, then PASS); CI 6 runs on `feat/transfer-edit`,
  1 failed (API test timeouts). #75: CI 1.
- Went well:
  - #70 shipped the plan's scope: `PATCH`/`DELETE /transfers/:transferId`, an atomic multi-account write in the ledger
    (`withCasSet`), ref amounts computed inside the DO queue, the edit dialog and permanent delete from the trash. Edge
    cases have tests, including a test that proves the transfer race retries.
  - Fixes found in design review went back into `docs/plans/transfer-edit.md` (`transferCurrencyCode`, skeleton field
    count, `transferName`), so the plan matches what shipped.
  - #75 was small and contained: a project headless Playwright MCP in `.mcp.json` and a headless-only rule in the
    designer, ui-critic and tester agents.
- Went wrong:
  - CI API tests timed out at vitest's 5s default. Cause: CI runners are about 2x slower than local machines and each
    API test repeats its setup. Fixed with `testTimeout: 20_000` in `apps/api/vitest.config.ts`; the per-test setup
    cost is unchanged. (Same incident as 2026-12-03-agent-team-and-deploy-fix.)
  - Five design-review rounds, each finding a new edge case: (1) the delete dialog did not name the transfer and there
    was no loading feedback; (2) the phone layout jumped because the skeleton had the wrong number of fields, and long
    notes made titles huge; (3) the layout jumped in the account-filtered view, fixed by having the API return
    `transferCurrencyCode`; (4) an unbreakable note overflowed the dialog, fixed with `wrap-anywhere`; (5) PASS.
    Cause: neither the designer before handover nor the ui-critic in round 1 tried extreme content (long unbreakable
    notes, cross-currency transfers, account-filtered views).
  - A bad merge left `uses: pnpm/action-setup@v4=6` in `.github/workflows/deploy-staging.yml`, and staging deploys
    failed silently until #73. Cause: nobody reviewed the workflow lines in the conflict resolution, PR CI does not run
    the deploy workflow, and nobody watched the deploy runs. (Same incident as 2026-12-03-agent-team-and-deploy-fix.)
  - Two reviewer agents used the same scratchpad worktree path and collided. Cause: the briefs did not give each
    reviewer its own path.
  - The Playwright MCP plugin opened a visible browser window on the user's screen. Cause: the plugin is headed by
    default; #75 added a headless project MCP and the headless-only rule.
  - The design stop hook kept flagging `legacy/moneymatter/` files although `.impeccable/config.json` listed them in
    `ignoreFiles`. Cause: the hook ignores `ignoreFiles` for these findings; per-file `ignoreValues` entries were
    needed.
  - A designer printed `.dev.vars` (real OAuth secrets) into its output. Cause: no rule against reading secret files
    in full.
  - The lead planned the sidebar without looking at the live moneymatter.app demo, so the user had to send
    screenshots. Cause: no step to capture the reference UI before shaping UI that mirrors it.
- Lessons:
  - ui-critic: in round 1, test extreme content: long unbreakable notes, cross-currency transfers, account-filtered
    and trash views, at phone width, and check that loading placeholders match the loaded layout. Seen 1 time.
  - designer: before handing over, check the same extreme content and that skeletons have the loaded field count.
    Seen 1 time.
  - designer (applies to every agent): never print `.dev.vars` or other secret files; to check which keys exist, list
    key names only. Seen 1 time.
  - designer: when the design stop hook flags `legacy/moneymatter/` files, add per-file `ignoreValues` entries in
    `.impeccable/config.json`; `ignoreFiles` does not silence it. Seen 1 time.
  - lead: give every reviewer in a brief its own worktree path, `scratchpad/wt-<role>-<tag>`. Seen 1 time.
  - lead: before planning UI that mirrors moneymatter, capture the live moneymatter.app demo in headless Playwright
    and link the screenshots in the brief. Seen 1 time.
  - verifier: check every `uses:` and `run:` line when a diff or conflict resolution touches `.github/workflows/`.
    Seen 2 times (same incident both times).
  - deployer: watch the "Deploy staging" run after every merge to `staging` and report a failure. Seen 2 times (same
    incident both times).
  - tester: keep API per-test setup well under the timeout for 2x slower CI. Seen 2 times (same incident both times).
  - ui-critic, designer, tester: headless browser only. Addressed in #75.
