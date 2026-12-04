# Test speed, hydration flag and dashboard grid plan (PRs #89, #90, #91)

- Outcome: merged (all three into `staging`)
- Rounds: #89 (docs) CI 3 runs: 1 format failure, then the `sidebar.spec.ts` reload test flaked and was re-run on
  each of the next two runs. #90 CI 1; its verifier sent back the tester's Ctrl+K retry, which became #91. #91
  implementer 5 (rounds 1 to 4 sent back for holes in the guard test), CI 1.
- Went well:
  - #90: the API test file went from 167s to 11s. `SELF.fetch` in `@cloudflare/vitest-pool-workers` got slower with
    every call in one file (the last test took 7.85s against 0.19s with a direct `worker.fetch(req, env, ctx)` call).
    The verifier proved this was the cause by swapping the helper back and timing it again.
  - #90: e2e specs now seed their data through `/api` instead of clicking through the UI.
  - The #90 verifier did not accept the tester's Ctrl+K retry and found the bug it was hiding: the root set
    `data-hydrated` 17 to 43 ms before the code-split `_app` layout had hydrated. #91 fixed it.
- Went wrong:
  - #90: the tester added a retry to make an e2e test pass without asking why the first try failed. Cause: nothing asks
    for a root cause before a retry or a longer wait goes into a test.
  - The same early `data-hydrated` is the likely cause of the `sidebar.spec.ts` "collapsed sidebar ... survive a reload"
    flake in CI on #83 and twice on #89. The lead re-ran it each time and never investigated. Cause: no rule says when
    a repeat flake gets its own investigation.
  - #91 took 5 implementer rounds, almost all on the static guard test (`apps/web/test/mark-hydrated.test.tsx`, about
    700 lines). Round 1 missed the router's default error and not-found pages. Round 2 treated "top-level" as a count of
    path segments and missed a code-split nested `errorComponent`. Round 3 matched the names `Suspense` and `Activity`
    without checking their imports, so the lucide `Activity` icon failed the check. Round 4 accepted only React imports
    and lost `const { Suspense } = React`. Cause: the cases the guard had to catch and ignore were never written down
    first, so each round fixed only the last hole the verifier found. Nobody asked whether a runtime check (an e2e test
    that the flag appears only after each route hydrates) would cost less than a source scanner that keeps growing.
  - #89: the planner formatted the plan with Prettier, but the repo uses oxfmt, so the CI format check failed.
  - #89: the PR branch was already checked out in another worktree. The planner pushed from a detached tip, which left
    that worktree's branch behind the remote. Cause: no check of `git worktree list` before pushing.
  - A verifier's first e2e run reused a server another agent had left on port 5210, so it tested the wrong code. Cause:
    the port was not checked as free before the run, and the server that held it was never stopped when its agent
    finished. This happened again after the port lessons were addressed in #72.
  - Side effect of #90: the direct handler call ends with `waitOnExecutionContext`, so API tests wait for `waitUntil`
    work and can no longer catch races with work that runs after the response.
  - Open, not fixed: on `/data`, "Earlier imports" formats the batch time on the server in UTC and in the browser in
    local time, which causes a hydration mismatch.
- Lessons:
  - tester: never add a retry, a longer wait or a re-press to make a test pass until you know why the first try failed.
    Write the cause in the handover; if it is an app bug, report it instead. The verifier treats any new retry in a
    test diff as a finding until its cause is shown.
  - lead: when the same test flakes in CI a second time, open an investigation task instead of re-running it again.
  - tester: API tests call the Worker through the direct `worker.fetch` helper in `apps/api/test/helpers.ts`, never
    `SELF.fetch`. Test `waitUntil` races separately, because the helper waits for them to finish.
  - implementer (and tester): before writing a static guard or lint-style test, list the cases it must catch and the
    cases it must ignore (default router pages, code-split nested routes, aliased or destructured imports, same-named
    identifiers from other packages) and add each one as a fixture. If a guard needs a second round to get its scope
    right, or grows past about 200 lines, ask the lead whether a runtime check should replace it.
  - planner (applies to every agent that edits docs): format with `pnpm format` (oxfmt) and run `pnpm format:check`.
    Never use Prettier.
  - every agent that pushes: run `git worktree list` before pushing. If another worktree holds the branch, push from
    that worktree or a new branch, never from a detached tip.
  - verifier (and tester, designer, ui-critic): check that your e2e or dev port is free (`lsof -i :<port>`) before
    starting, and stop every server you started before you finish.
  - implementer: dates and times rendered on the server use an explicit time zone, or render only after hydration.
