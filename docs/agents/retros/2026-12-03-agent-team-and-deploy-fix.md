# Agent team improvements and the staging deploy fix (PR #72, PR #73)

- Outcome: both merged into `staging` (#72 as fbef9f0, #73 as 6146343)
- Rounds: verifier not reported in the brief; CI 1 for each PR (green on the first run). The "Deploy staging" runs
  for both merges were still running when this retro was written, so the fix is not yet confirmed on staging.
- Went well:
  - #72: the improver turned the repeated lessons into agent changes: a question in `lead.md` about skipping a third
    review round, complete round-1 checklists for docs and UI in the verifier and ui-critic, and a separate dev port for
    each role through `.claude/skills/dev-port`. CI passed on the first run.
  - #72 left `LEARNINGS.md` unchanged to avoid a conflict with #71. This retro marks those lessons as addressed.
  - #73 was a one-line fix (`pnpm/action-setup@v4=6` -> `@v6`) and shipped soon after the failing runs were noticed.
- Went wrong:
  - Every "Deploy staging" run on `staging` failed from the dependabot `pnpm/action-setup` merge (1ec83c6) until #73,
    so #67 to #71 never reached the staging environment. Cause: a conflict in `deploy-staging.yml` was resolved by hand
    and left `uses: pnpm/action-setup@v4=6` in the `e2e` job. Nobody reviewed the resolved lines, and PR CI does not
    run the deploy workflow, so the bad reference passed every PR check.
  - Nobody noticed the failures for five merges; an implementer saw them by chance while fixing #70's test timeouts.
    Cause: no agent is asked to check the "Deploy staging" run after a merge to `staging`.
  - #70: API tests timed out at vitest's 5s default because CI runners are about 2x slower than local machines. Cause:
    each of the 144 tests repeats about 0.8s of setup (migrations, reset, signups), which leaves little headroom. The
    fix was `testTimeout: 20_000` in `apps/api/vitest.config.ts`; the per-test setup cost is still there.
- Lessons:
  - deployer: after every merge to `staging`, watch the "Deploy staging" run to the end and report a failure to the
    lead straight away. Seen 1 time.
  - verifier: when a diff or a merge-conflict resolution touches `.github/workflows/`, read every changed `uses:` and
    `run:` line and check that action references are valid, because PR CI does not run the deploy workflows. Seen 1
    time.
  - tester: when a test adds per-test setup to the API suite, measure the per-test time and keep it well under the
    timeout with room for CI runners about 2x slower; move shared setup to `beforeAll` where tests allow it, rather
    than only raising `testTimeout`. Seen 1 time.
