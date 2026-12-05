---
slug: agents-decisions-first
branch: chore/agents-decisions-first
pr: none
status: in_progress
repairs: 0/2
active_cycle: none
verifier: none
ui_critic: n/a
next: lead briefs the improver for phase 1
---

# agents-decisions-first: durable run

The block above follows `docs/agents/templates/run.md`. The lead sets `status` through its brief; makers append
history rows. Repairs are shared across code/UI/tests/CI and never reset on resume.

- Contract: `docs/plans/agents-decisions-first.md` (AC-1..AC-6 frozen in the planner's commit on this branch; no
  `escalate` decision open)
- Base SHA: 4ce13cd030607afd30f80cc1bf97595d7f6a9430 (origin/develop, includes PRs #132 and #133)
- Head SHA: the planner's commit on top of base (record-only; no code yet)
- Worktree / environment: `/Users/rafalwolak/dev/cloudflare/money-tracker.online.worktrees/chore-agents-decisions-first`,
  branch `chore/agents-decisions-first`, macOS Darwin 27.3.0, Node v26.13.0, pnpm 10.28.0
- Findings register: agents-decisions-first.findings.md

## Baseline (before edits, pinned base)

Run on `4ce13cd` in the worktree, default TMPDIR, logs in the planner's session scratchpad (not durable; results
below).

| Command / required?                                                                                                              | Environment | Result / known failures                                                                                                      | Log / artifact   |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `pnpm install --frozen-lockfile` / yes                                                                                           | macOS       | pass (WARN: pnpm ignores `pnpm.onlyBuiltDependencies`; pre-existing, F-1)                                                    | local scratchpad |
| `pnpm format:check` / yes                                                                                                        | macOS       | pass, 570 files                                                                                                              | local scratchpad |
| `pnpm lint` / yes                                                                                                                | macOS       | pass, exit 0                                                                                                                 | local scratchpad |
| `pnpm typecheck --force` / yes                                                                                                   | macOS       | pass, 9/9 tasks, 0 cached                                                                                                    | local scratchpad |
| `pnpm test --force` / yes                                                                                                        | macOS       | pass: agents 85/85; turbo 8/8, 0 cached (shared 65, oxlint-plugin 109, spike 6, db 22, ledger 59, web 570, auth 14, api 160) | local scratchpad |
| `node .claude/skills/agent-docs/agent-docs.mjs --check` / yes                                                                    | macOS       | `agent-docs: ok`                                                                                                             | local scratchpad |
| `node --test '.claude/skills/agent-ops/*.test.mjs' '.claude/skills/agent-docs/*.test.mjs' docs/agents/sdlc-state.test.mjs` / yes | macOS       | pass, 78/78                                                                                                                  | local scratchpad |
| `git status --porcelain` after gate                                                                                              | macOS       | clean                                                                                                                        | local scratchpad |

Word budgets at base (`wc -w`): `lead.md` 1415, `planner.md` 404, `researcher.md` 273, `templates/spec.md` 224.

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA | AC → evidence / commands |
| --------------------- | -------------------- | -------------------------- | ------------------------ |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

## Final certification / delivery

- Required checks and SHA:
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable): not applicable (no UI)
- Merge authorization / risk: Agent change; Rafał merges (hard stop)
- Staging CI URL + SHA / smoke:
- Automatic release PR / staging-tested head:
- If blocked: open evidence, unchecked surfaces, concrete options (no third repair)
