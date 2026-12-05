---
slug: agent-ops-tmpdir-symlink
branch: fix/agent-ops-tmpdir-symlink
pr: 131
status: done
repairs: 1/2
active_cycle: none
verifier: rounds=2 verdict=PASS sha=ff3df44d1e0bc0971b3b19cd004bcf441437310b
ui_critic: n/a
next: nothing, merged into develop
---

# agent-ops-tmpdir-symlink: durable run

- Contract: `docs/plans/agent-ops-tmpdir-symlink.md` (AC-1..AC-3 frozen at d3135ba)
- Base SHA: 17da702b25590263aa740e3232c9f1e885a9065f (origin/develop); contract commit d3135bae0ba68dfe51a48607a53eace907638268
- Head SHA: 715c2aaa153b50002a9edf7060315c4b2e9462c7 (repair 1 test); run/findings commit follows
- Worktree / environment: `/Users/rafalwolak/dev/cloudflare/money-tracker.online.worktrees/fix-agent-ops-tmpdir-symlink`, branch `fix/agent-ops-tmpdir-symlink`, macOS (darwin), Node v26.13.0, pnpm 10.28.0, default `TMPDIR=/var/folders/vv/.../T/`
- Findings register: agent-ops-tmpdir-symlink.findings.md

## Baseline (before edits, pinned base)

Run on d3135ba (base plus contract doc only).

| Command / required?                    | Environment           | Result / known failures                                                                                                                   | Log / artifact   |
| -------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `pnpm install --frozen-lockfile` / yes | macOS                 | pass                                                                                                                                      | local scratchpad |
| `pnpm format:check` / yes              | macOS                 | pass                                                                                                                                      | local scratchpad |
| `pnpm typecheck --force` / yes         | macOS                 | pass, 8/8 tasks                                                                                                                           | local scratchpad |
| `pnpm test --force` / yes              | macOS, default TMPDIR | fail: `test:agents` 54/56, `workflow.test.mjs:56` and `:70` fail with "... build is reached through a symbolic link" (F-1); turbo not run | local scratchpad |
| `git status --short` after gate        | macOS                 | clean                                                                                                                                     | -                |

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings                   | Result / full reviewed SHA                                                                 | AC → evidence / commands                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| initial               | d3135ba / F-1, F-2 (F-3, F-4 deferred) | implemented at e3a30c3; self-check, no independent review yet                              | AC-1: default TMPDIR, `node --test .claude/skills/agent-ops/workflow.test.mjs` 4/4 pass; `pnpm test --force` exit 0: agents 57/57, turbo 7/7 tasks; `pnpm typecheck --force` 8/8; `pnpm format:check` pass; `git status` clean apart from the change. AC-2: `git diff --quiet 17da702 -- .github` (guard unchanged); with the guard's "reached through a symbolic link" condition prefixed by `false &&` in `deploy-production.yml` (not committed, restored from a copy) the new test fails 3/4 ("Expected actual to be strictly unequal to: 0"), restored 4/4; Linux proxy `TMPDIR=$(realpath $TMPDIR)` 4/4; CI pending. AC-3: diff 17da702..head touches only `.claude/skills/agent-ops/workflow.test.mjs` and `docs/plans/agent-ops-tmpdir-symlink*`                                                                                                                                                                                                                                                                                          |
| initial review        | e3a30c3 / F-1, F-2                     | PASS at 157053aceb7082fb98bb34f5b3aa0b4f60bd3849 (independent verifier) with nits F-5, F-6 | verifier: AC-1..AC-3 met; nits F-5 (test covers only a leaf link), F-6 (F-4 cites the wrong staging line)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1                     | 157053a / F-5, F-6                     | repaired at 715c2aa; self-check, awaiting independent recheck                              | F-5: `linkedRoot` fixture (every path, RUNNER_TEMP included, goes through a link to the real fixture root) and test "production rejects a build output whose ancestor is a symbolic link". Mutations in throwaway copies of `.github/workflows` + the test (scratchpad, nothing committed; `git diff --quiet 17da702 -- .github` holds in the worktree): control 5/5; guard condition at `deploy-production.yml:366` replaced by `fs.lstatSync(process.env.ARTIFACT_DIR).isSymbolicLink()` → 4/5, only the `linkedRoot` test fails ("Expected actual to be strictly unequal to: 0"), `linkedBuild` passes; condition prefixed by `false &&` → 3/5, both symlink tests fail. F-6: F-4 cites `deploy-staging.yml:384` (78c46e2). Gate on 715c2aa, default `TMPDIR=/var/folders/...`: `pnpm format:check` pass; `pnpm typecheck --force` 8/8; `pnpm test --force` exit 0, agents 58/58, turbo 7/7; `git status` clean. AC-3: diff 17da702..head touches only `.claude/skills/agent-ops/workflow.test.mjs` and `docs/plans/agent-ops-tmpdir-symlink*` |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

## Final certification / delivery

- Required checks and SHA: local gate on 715c2aa (see cycle 1); CI pending
- Independent verifier PASS SHA / evidence: pending
- UI critic PASS SHA / evidence (or not applicable): not applicable (no UI change)
- Merge authorization / risk: pending
- Staging CI URL + SHA / smoke: pending
- Automatic release PR / staging-tested head: pending
- If blocked: n/a
