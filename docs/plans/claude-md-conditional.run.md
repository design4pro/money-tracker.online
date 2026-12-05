---
slug: claude-md-conditional
branch: chore/claude-md-conditional
pr: 129
status: done
repairs: 1/2
active_cycle: none
verifier: rounds=2 verdict=PASS sha=67b4ca56a8686078348281c42abd7b37547393f5
ui_critic: n/a
next: nothing, merged into develop
---

# claude-md-conditional: durable run

- Contract: docs/plans/claude-md-conditional.md v1
- Base SHA: 662d6e7cfda11281b812b3c7476b9fa5b1e2282c
- Head SHA: 9217d9c3b92b5a08ccd94910f27bcac3d3fa6718
- Worktree / environment: ../money-tracker.online.worktrees/chore-claude-md-conditional, macOS, Node per engines
- Findings register: claude-md-conditional.findings.md

## Baseline (before edits, pinned base)

| Command / required?                 | Environment | Result / known failures                    | Log / artifact                      |
| ----------------------------------- | ----------- | ------------------------------------------ | ----------------------------------- |
| `pnpm format:check` (required)      | local macOS | pass                                       | lead scratchpad baseline/format.log |
| `pnpm typecheck --force` (required) | local macOS | pass                                       | baseline/typecheck.log              |
| `pnpm test --force` (required)      | local macOS | FAIL: 2 production-checker tests (see F-1) | baseline/test.log                   |

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA                                           | AC → evidence / commands                                                                                                                                                                                                                                    |
| --------------------- | -------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| initial               | 729d97c / —          | FAIL at 729d97c56909c98f8967e79dc19806f7eaf8a6a; findings F-3..F-6   | AC-2, AC-3 → F-3..F-6 (findings register)                                                                                                                                                                                                                   |
| 1                     | 729d97c / F-3..F-6   | fixed at 9217d9c3b92b5a08ccd94910f27bcac3d3fa6718; awaiting verifier | AC-2, AC-3 → F-3..F-6 fixed; AC-4: 314 words (limit 318); AC-5: `pnpm format:check` pass, `pnpm typecheck --force` pass, `pnpm test --force` FAIL only F-1 (2 production-checker tests, as baseline), `turbo run test --force` 7/7 pass; F-2 drift restored |

## Final certification / delivery

- Required checks and SHA:
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable): not applicable
- Merge authorization / risk: hard stop (CLAUDE.md) — Rafał merges
