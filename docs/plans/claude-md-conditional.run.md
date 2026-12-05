# claude-md-conditional: durable run

- Contract: docs/plans/claude-md-conditional.md v1
- Base SHA: 662d6e7cfda11281b812b3c7476b9fa5b1e2282c
- Head SHA: 662d6e7cfda11281b812b3c7476b9fa5b1e2282c
- Worktree / environment: ../money-tracker.online.worktrees/chore-claude-md-conditional, macOS, Node per engines
- Stage: implement
- Repairs started: 0/2 (shared across code/UI/tests/CI; never reset on resume)
- Active repair: none
- Findings register: claude-md-conditional.findings.md

## Baseline (before edits, pinned base)

| Command / required?                 | Environment | Result / known failures                    | Log / artifact                      |
| ----------------------------------- | ----------- | ------------------------------------------ | ----------------------------------- |
| `pnpm format:check` (required)      | local macOS | pass                                       | lead scratchpad baseline/format.log |
| `pnpm typecheck --force` (required) | local macOS | pass                                       | baseline/typecheck.log              |
| `pnpm test --force` (required)      | local macOS | FAIL: 2 production-checker tests (see F-1) | baseline/test.log                   |

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA | AC → evidence / commands |
| --------------------- | -------------------- | -------------------------- | ------------------------ |

## Final certification / delivery

- Required checks and SHA:
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable): not applicable
- Merge authorization / risk: hard stop (CLAUDE.md) — Rafał merges
