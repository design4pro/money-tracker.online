---
slug: agents-task-ledger
branch: chore/agents-task-ledger
pr: none
status: in_progress
repairs: 0/2
active_cycle: none
verifier: none
ui_critic: n/a
next: improver implements phase 7
---

# agents-task-ledger: durable run

The block above follows D-2 in the contract and `docs/agents/templates/run.md`. The lead sets `status` through its
brief; makers append history rows. Repairs are shared across code/UI/tests/CI and never reset on resume.

- Contract: `docs/plans/agents-task-ledger.md` (AC-1..AC-8 frozen in the planner's commit on this branch)
- Base SHA: 14546b2e7fa993eb2ca5439ba32bec7ee94e4821 (origin/develop, includes PR #132)
- Head SHA: the planner's commit on top of base (record-only; no code yet)
- Worktree / environment: `/Users/rafalwolak/dev/cloudflare/money-tracker.online.worktrees/chore-agents-task-ledger`,
  branch `chore/agents-task-ledger`, macOS Darwin 27.3.0 arm64, Node v26.13.0 (CI: `.nvmrc`), pnpm 10.28.0
- Findings register: agents-task-ledger.findings.md

## Baseline (before edits, pinned base)

Run on `14546b2` in the worktree, default TMPDIR, logs in the planner's session scratchpad (not durable; results
below).

| Command / required?                                           | Environment | Result / known failures                                                                                                                | Log / artifact   |
| ------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `pnpm install --frozen-lockfile` / yes                        | macOS       | pass (WARN: pnpm ignores `pnpm.onlyBuiltDependencies`; pre-existing, F-7)                                                              | local scratchpad |
| `pnpm format:check` / yes                                     | macOS       | pass, 565 files                                                                                                                        | local scratchpad |
| `pnpm lint` / yes                                             | macOS       | pass, exit 0                                                                                                                           | local scratchpad |
| `pnpm typecheck --force` / yes                                | macOS       | pass, 9/9 tasks, 0 cached                                                                                                              | local scratchpad |
| `pnpm test --force` / yes                                     | macOS       | pass: agents 58/58; turbo 8/8, 0 cached (shared 65, oxlint-plugin 109, spike-ledger-d1 6, db 22, ledger 59, web 570, auth 14, api 160) | local scratchpad |
| `node .claude/skills/agent-docs/agent-docs.mjs --check` / yes | macOS       | `agent-docs: ok`                                                                                                                       | local scratchpad |
| `node --test '.claude/skills/agent-ops/*.test.mjs'` / yes     | macOS       | pass, 21/21                                                                                                                            | local scratchpad |
| `git status --porcelain` after gate                           | macOS       | clean                                                                                                                                  | local scratchpad |

Other base facts the plan relies on:

| Probe                                                 | Result                                                                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `wc -w` prompts at base                               | planner 426, implementer 487, lead 1415, retro 418, improver 311                                            |
| `oxfmt` on a run file with frontmatter (scratch copy) | collapses `slug:   demo` to `slug: demo`; rewrites `"Rafał: merge PR #133"` as `'Rafał: merge PR #133'`     |
| existing `docs/plans/*.run.md`                        | 5 files, none with a block; all still say Stage verify with PASS pending, though PRs #124, #129-#132 merged |
| `grep -in float docs/agents/LEARNINGS*.md`            | no lesson: no money-as-float lesson to move (AC-6)                                                          |
| `pnpm lint` in workflows                              | `ci.yml` yes; `deploy-staging.yml`, `deploy-production.yml` no (F-2)                                        |

## Implementation log (improver, initial implementation, no repair cycle)

Lead decisions adopted (brief, 2026-12-05): D-3, D-6, D-8 stay; F-5 and F-6 fixed here; F-1, F-2 stay deferred.

| Phase                   | Commit              | Evidence                                                                                                                                                                                                                                                                                      |
| ----------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 (AC-1)                | `380d234`           | `wc -w`: planner 426 → 404, implementer 487 → 476 (478 after phase 2 adds `lint`); `agent-docs --check` ok; `format:check` ok. The planner prompt's section is named `## Plan` (as in the template), not `## Phases`. F-6 line replaced in the same edit                                      |
| 2 (AC-5)                | `17d0b78`           | `grep -rn "format:check" CLAUDE.md .claude/agents .claude/skills/agent-handoff docs/agents/*.md docs/agents/templates`: the only lines without `lint` are `LEARNINGS-archive.md:30,47` (lesson history) and `agent-handoff/SKILL.md:29` (the docs formatting rule, not a gate)                |
| 3 (AC-6)                | `8cea6c0`           | `grep -c 'direct-worker-fetch\|api-error-codes' docs/agents/LEARNINGS.md` → 0; `grep -in float docs/agents/LEARNINGS*.md` → no money-as-float lesson, none moved; `tester/waituntil-races` keeps the `waitUntil` clause (F-5)                                                                 |
| 4 (AC-7)                | `0d70517`           | `agent-docs.test.mjs` red before the script change (fixture lines with a tag did not match the lesson format: 4 tests failed), 23/23 after; `wc -w`: retro 418 → 413, improver 311 → 310; oxfmt leaves `[enforce: prose — …]` unchanged (probe on a scratch edit of `LEARNINGS.md`, reverted) |
| 5 (AC-2, AC-3 backfill) | `6593b96`           | `ledger.test.mjs` red before `ledger.mjs` (`ERR_MODULE_NOT_FOUND`), 14/14 after; `parseRunRecord` over `docs/plans/*.run.md` after `oxfmt` → 6 records, 0 problems, 0 legacy; `wc -w lead.md` 1415 → 1414                                                                                     |
| 6 (AC-3)                | this phase's commit | `ledger.test.mjs` red before the listing (`derivedStatus` export missing), 23/23 after; outputs below                                                                                                                                                                                         |

`node .claude/skills/agent-ops/ledger.mjs` (working tree, during phase 6):

```text
| slug | status | repairs | PR | last PASS SHA (verifier, ui-critic) | next |
| --- | --- | --- | --- | --- | --- |
| agent-ops-tmpdir-symlink | done | 1/2 | #131 | verifier ff3df44, ui-critic n/a | nothing, merged into develop |
| agents-task-ledger | in_progress | 0/2 | none | verifier -, ui-critic n/a | improver implements phase 6 |
| astro-generated-drift | done | 0/2 | #130 | verifier de11568, ui-critic n/a | nothing, merged into develop |
| claude-md-conditional | done | 1/2 | #129 | verifier 67b4ca5, ui-critic n/a | nothing, merged into develop |
| oxlint-lesson-rules | done | 0/2 | #132 | verifier 75ee0f7, ui-critic n/a | nothing, merged into develop |
| production-resources | done | 1/2 | #124 | verifier a8ca33c, ui-critic n/a | nothing, merged into develop |

## Waiting on Rafał

- none

## Problems

- none
```

`node .claude/skills/agent-ops/ledger.mjs --ref origin/develop` (exit 0; the 5 legacy files until this PR merges;
`--remotes` gives the same, since this branch is not pushed):

```text
No run records.

## Waiting on Rafał

- none

## Problems

- origin/develop: docs/plans/agent-ops-tmpdir-symlink.run.md — no run block (legacy record)
- origin/develop: docs/plans/astro-generated-drift.run.md — no run block (legacy record)
- origin/develop: docs/plans/claude-md-conditional.run.md — no run block (legacy record)
- origin/develop: docs/plans/oxlint-lesson-rules.run.md — no run block (legacy record)
- origin/develop: docs/plans/production-resources.run.md — no run block (legacy record)
```

`--ref nope` → exit 1, one line: `ledger: ref "nope" does not resolve to a commit in <root>`.

Backfill sources (`gh pr list --state all --head <branch> --json number,state`, `gh pr view <n> --json body` "Review
history" and `review-rounds` marker, and each file's own bullets):

| Record                     | pr / status        | repairs                                              | verifier                                           | ui_critic            |
| -------------------------- | ------------------ | ---------------------------------------------------- | -------------------------------------------------- | -------------------- |
| `agent-ops-tmpdir-symlink` | #131 MERGED → done | file: 1/2; active 1 completed by round 2 PASS → none | PR body round 2 PASS `ff3df44…`, marker verifier=2 | file: not applicable |
| `astro-generated-drift`    | #130 MERGED → done | file: 0/2, none                                      | PR body round 1 PASS `de11568…`, marker verifier=1 | file: not applicable |
| `claude-md-conditional`    | #129 MERGED → done | file: 1/2; active 1 completed by round 2 PASS → none | PR body round 2 PASS `67b4ca5…`, marker verifier=2 | file: not applicable |
| `oxlint-lesson-rules`      | #132 MERGED → done | file: 0/2, none                                      | PR body round 1 PASS `75ee0f7…`, marker verifier=1 | file: not applicable |
| `production-resources`     | #124 MERGED → done | file: 1/2, none                                      | PR body PASS `a8ca33c…`, marker verifier=1         | file: not applicable |

`production-resources.run.md` kept its cycle-1 explanation as `- Repair cycle 1: …` instead of dropping it with the
`Active repair` bullet.

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA | AC → evidence / commands |
| --------------------- | -------------------- | -------------------------- | ------------------------ |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

## Final certification / delivery

- Required checks and SHA:
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable): not applicable (no UI change)
- Merge authorization / risk: Agent change; Rafał merges (hard stop)
- Staging CI URL + SHA / smoke:
- Automatic release PR / staging-tested head:
- If blocked: open evidence, unchecked surfaces, concrete options (no third repair)
