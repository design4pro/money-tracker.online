---
slug: <slug>
branch: <branch>
pr: none
status: todo
repairs: 0/2
active_cycle: none
verifier: none
ui_critic: n/a
next: lead briefs the planner
---

# <slug>: durable run

The block above is the task's state; `node .claude/skills/agent-ops/ledger.mjs` lists every block. Only the lead sets
`status` (`todo | in_progress | in_review | blocked | waiting_on_rafal | done | canceled`) and, after each review,
`verifier`/`ui_critic`, through its brief (the planner sets `waiting_on_rafal` while an `escalate` decision is Open); the
maker writes the brief's values unchanged and appends history rows. `pr`: `none` or the number. `repairs`: `n/2`,
shared across code/UI/tests/CI, never reset on resume; `active_cycle`: `none`, `1` or `2`, not above `repairs`.
`verifier`, `ui_critic`: `none` (not reviewed yet), `n/a` (ui_critic only: no UI) or
`rounds=<n> verdict=<PASS|FAIL> sha=<full head SHA reviewed>`. `next`: one line, who does what next. Quote a value
that holds `: ` or ` #`.

- Contract: <spec / issue + version>
- Base SHA: <full SHA>
- Head SHA: <full SHA>
- Worktree / environment:
- Findings register: <slug>.findings.md

## Baseline (before edits, pinned base)

| Command / required? | Environment | Result / known failures | Log / artifact |
| ------------------- | ----------- | ----------------------- | -------------- |

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA | AC → evidence / commands |
| --------------------- | -------------------- | -------------------------- | ------------------------ |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

## Final certification / delivery

- Required checks and SHA:
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable):
- Merge authorization / risk:
- Staging CI URL + SHA / smoke:
- Automatic release PR / staging-tested head:
- If blocked: open evidence, unchecked surfaces, concrete options (no third repair)
