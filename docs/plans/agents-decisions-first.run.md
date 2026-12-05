---
slug: agents-decisions-first
branch: chore/agents-decisions-first
pr: none
status: in_progress
repairs: 1/2
active_cycle: 1
verifier: rounds=1 verdict=FAIL sha=8ad74cc56448fa68a0409e54d201e6aa69352e08
ui_critic: n/a
next: lead briefs the verifier (round 2) on 9ccf989, last reviewed 8ad74cc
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

## Removed prompt sentences (phases 3-4; line numbers at the commit that made the cut)

Each cut rule still has a home; nothing was cut that lived only in the removed text.

| Removed from                 | Sentence                                                                                                                                                       | Still stated at                                                                                                                                                                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lead.md:31` (base)          | "Adopt research recommendations by default and record assumptions."                                                                                            | rewritten in place, `lead.md:31` ("Adopt `default` decisions and research recommendations without asking, record assumptions"); `SDLC.md:11-12`                                                                                                                                      |
| `lead.md:44` (base)          | "In these pipelines `deployer` means: open PR → CI → merge-risk → merge to `develop` if low with no ⚠️, else ask the user with the assessment."                | `deployer.md:18-19` (PR, CI), `deployer.md:28-30` (merge-risk, merge if low with no ⚠️, otherwise the user decides), `lead.md:63` (agent merges at low risk with no ⚠️; anything else waits for the user), `lead.md:79` (report each PR left for the user with its merge-risk block) |
| `lead.md:44` (base)          | "Brief it to merge, naming the head commit the verifier (and ui-critic) passed."                                                                               | `briefs.md:21` (`deployer`: merge yes/no; the head SHA each reviewer passed), `deployer.md:27`                                                                                                                                                                                       |
| `planner.md:24-26` (base)    | `## Goal`: what the user gets; link the issue or use this as the PR-linked contract; freeze AC-n and non-goals before edits; use the template.                 | `planner.md:21` (write from the template), `templates/spec.md:3-5`, `templates/spec.md:10`, `SDLC.md:8-10`                                                                                                                                                                           |
| `planner.md:28-30` (base)    | `## Non-goals and research decision`: exclusions, recommended option adopted by default, evidence and assumptions; no unknowns = explain the existing pattern. | `templates/spec.md:5`, `templates/spec.md:14-19`, `SDLC.md:11-12`                                                                                                                                                                                                                    |
| `planner.md:32-34` (base)    | `## Plan`: ordered phases with precedence, result, files (reuse by path), tests first, Automated/Manual verification checkboxes.                               | `templates/spec.md:43-57`                                                                                                                                                                                                                                                            |
| `planner.md:34` (base)       | A changed shared component lists every consumer; a shown field is set in the review and e2e seeds in the first phase (`check:fields`).                         | kept, `planner.md:21`                                                                                                                                                                                                                                                                |
| `planner.md:36-38` (base)    | `## Data and money`: schema/migration changes, big.js TEXT decimals, writes through LedgerDO.                                                                  | kept, `planner.md:21` (when schema or amounts change)                                                                                                                                                                                                                                |
| `planner.md:40-42` (base)    | `## Risks`: what can break, and how we would notice.                                                                                                           | `templates/spec.md:59-61`                                                                                                                                                                                                                                                            |
| `planner.md:44-46` (base)    | `## Acceptance`: AC-1… outcomes and evidence/check mapping; changes require Rafał; never rewrite acceptance after implementation.                              | `templates/spec.md:10-12`, `templates/spec.md:63`, `SDLC.md:62-67`                                                                                                                                                                                                                   |
| `planner.md:49` (base)       | Return "any question only the user can answer".                                                                                                                | replaced by "the open `escalate` decisions" (`planner.md:23`); boundaries at `SDLC.md:62-67`                                                                                                                                                                                         |
| `researcher.md:11` (base)    | "You research one question for the lead and return a decision-ready answer."                                                                                   | rewritten in place, `researcher.md:11` (current behaviour for the decision the brief names); `RECOMMENDATION:` line `researcher.md:32`                                                                                                                                               |
| `researcher.md:20` (base)    | "Stop when the answer is supported; do not read everything."                                                                                                   | rewritten in place as "Stop once the answer is supported." (`researcher.md:20`)                                                                                                                                                                                                      |
| `researcher.md:25` (base)    | `ANSWER: <one or two sentences>`                                                                                                                               | folded into one `### <finding>` header per finding (`researcher.md:27`), per D-7                                                                                                                                                                                                     |
| `researcher.md:26` (base)    | `RECOMMENDATION: <default option to adopt, with file paths and rationale; no routine approval request>`                                                        | `researcher.md:32` (option, why, class, paths; no approval request); routine approval rounds: `SDLC.md:11-12`, `SDLC.md:62-67`                                                                                                                                                       |
| `researcher.md:27` (base)    | `ASSUMPTIONS: <record in the contract; escalate only SDLC.md boundaries>`                                                                                      | assumptions: `UNKNOWNS:` `researcher.md:33`; escalate only boundaries: class on `researcher.md:32`, defined at `templates/spec.md:23-24` and `SDLC.md:62-67`                                                                                                                         |
| `researcher.md:28-29` (base) | `EVIDENCE: - <claim> — <source: path:line or URL>`                                                                                                             | `researcher.md:27-28` (finding header + `path:line or URL`)                                                                                                                                                                                                                          |
| `researcher.md:30` (base)    | `OPTIONS CONSIDERED: <only if a real trade-off exists, one line each>`                                                                                         | `researcher.md:31` (`OPTIONS: <real trade-offs, one line each>`)                                                                                                                                                                                                                     |
| `researcher.md:31` (base)    | `UNKNOWNS: <what you could not confirm>`                                                                                                                       | `researcher.md:33`                                                                                                                                                                                                                                                                   |
| `lead.md:31` (`8ad74cc`)     | "the run `status` is `waiting_on_rafal` meanwhile. Pass his answers in the next brief."                                                                        | rewritten in place, `lead.md:31` (the planner's commit sets it; no maker brief on that status until answers are recorded; the next brief restores `in_progress`); `planner.md:23`; `templates/run.md:15-17`                                                                          |
| `lead.md:48` (`8ad74cc`)     | "Every brief links the contract, run, findings register, pinned base/head and current repair counter."                                                         | `briefs.md:6` (frozen issue/spec, durable run, findings register, full base/head SHA, repairs started); `lead.md:48` still points to `briefs.md`                                                                                                                                     |

## Maker gate (phase 6, head `7f2f97971b6feeb5a5f2f91dab9932a0040507b5`)

Run by the improver in the worktree, macOS, Node v26.13.0, pnpm 10.28.0; logs in the improver's session scratchpad
(not durable; results below). The commit that records this table changes only `docs/plans/agents-decisions-first*`.

| Command                                                                                                                    | Result                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force`                                            | exit 0; typecheck 9/9, 0 cached; agents 86/86; turbo 8/8, 0 cached (shared 65, oxlint-plugin 109, spike 6, db 22, ledger 59, web 570, auth 14, api 160) |
| `node .claude/skills/agent-docs/agent-docs.mjs --check`                                                                    | `agent-docs: ok`                                                                                                                                        |
| `node --test '.claude/skills/agent-ops/*.test.mjs' '.claude/skills/agent-docs/*.test.mjs' docs/agents/sdlc-state.test.mjs` | 79/79 (78 at base + "no AC freeze while an escalate decision is open")                                                                                  |
| new test on the base model (before the `sdlc-state.mjs` edit)                                                              | fail: `Missing expected exception` at `sdlc-state.test.mjs:186` (open `escalate` accepted)                                                              |
| `git diff --stat 4ce13cd..7f2f979`                                                                                         | 13 files, all under `.claude/agents/`, `.claude/skills/`, `docs/agents/`, `docs/plans/agents-decisions-first*`                                          |
| `wc -w` lead / planner / researcher / `templates/spec.md`                                                                  | 1415 → 1413 / 404 → 368 / 273 → 273 / 224 → 381                                                                                                         |
| tool smoke `claude --agent <lead,planner,researcher> -p "List the names of every tool…"`                                   | identical to the same smoke on base `4ce13cd` (frontmatter unchanged)                                                                                   |
| `git status --porcelain` after gate                                                                                        | clean                                                                                                                                                   |

## Repair cycle 1 gate (head `9ccf98907aabcc178328cb0bed208eb05362dbbf`)

Run by the improver in the worktree, macOS, Node v26.13.0, pnpm 10.28.0, started 2026-12-05T20:53:15Z; logs in the
improver's session scratchpad (not durable; results below). The commit that records this changes only
`docs/plans/agents-decisions-first*`.

| Command                                                                                                                    | Result                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force`                                            | exit 0 each (lint exit 0, no 254); format 573 files; typecheck 9/9, 0 cached; agents 86/86; turbo 8/8, 0 cached (shared 65, oxlint-plugin 109, spike 6, db 22, ledger 59, web 570, auth 14, api 160) |
| `node .claude/skills/agent-docs/agent-docs.mjs --check`                                                                    | `agent-docs: ok`                                                                                                                                                                                     |
| `node --test '.claude/skills/agent-ops/*.test.mjs' '.claude/skills/agent-docs/*.test.mjs' docs/agents/sdlc-state.test.mjs` | 79/79 (the three F-4 dates are cases inside an existing test)                                                                                                                                        |
| F-4 cases on the unfixed `isDate`                                                                                          | fail: `RangeError: Invalid time value` for `2026-13-01` (expected `/decision/`)                                                                                                                      |
| `wc -w` lead / planner                                                                                                     | 1413 → 1415 (cap 1415) / 368 → 385 (cap 404)                                                                                                                                                         |
| `git status --porcelain` after gate                                                                                        | clean                                                                                                                                                                                                |

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings                                                                                          | Result / full reviewed SHA                                                             | AC → evidence / commands                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1 start               | 8ad74cc56448fa68a0409e54d201e6aa69352e08 / verifier round 1 FAIL: F-3 (major), F-4 (nit), F-5 (nit, deferred) | in progress                                                                            | F-3 → AC-1/AC-2; F-4 → AC-1 model; F-5 → plan Risks                                                                            |
| 1 end                 | F-3 `4f53e5f`, F-4 `c84dad0`, F-5 plan text `9ccf989`                                                         | maker gate green on 9ccf98907aabcc178328cb0bed208eb05362dbbf; verifier round 2 pending | F-3 → `lead.md:31`, `planner.md:23`, `templates/run.md:15-17`; F-4 → 3 date cases in `sdlc-state.test.mjs`; cycle 1 gate above |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

## Final certification / delivery

- Required checks and SHA: maker gate green on `9ccf98907aabcc178328cb0bed208eb05362dbbf` (repair cycle 1 gate); verifier to rerun on the final head
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable): not applicable (no UI)
- Merge authorization / risk: Agent change; Rafał merges (hard stop)
- Staging CI URL + SHA / smoke:
- Automatic release PR / staging-tested head:
- If blocked: open evidence, unchecked surfaces, concrete options (no third repair)
