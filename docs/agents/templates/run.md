# <slug>: durable run

- Contract: <spec / issue + version>
- Base SHA: <full SHA>
- Head SHA: <full SHA>
- Worktree / environment:
- Stage: triage | baseline | implement | verify | blocked | ready | deployed
- Repairs started: 0/2 (shared across code/UI/tests/CI; never reset on resume)
- Active repair: none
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
