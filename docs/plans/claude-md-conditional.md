# claude-md-conditional: contract

- Request / GitHub issue: Rafał ran `/improve-claude-md` (2026-12-05); this PR-linked spec.
- Problem and desired outcome: root `CLAUDE.md` is a flat list, so task-specific rules (UI, money, legacy, git) compete for attention on every task. Restructure it with bare foundational context plus `<important if="...">` blocks per the improve-claude-md skill, keeping every rule and command.
- Non-goals: changing any rule's meaning; editing `.claude/agents/**`, `docs/agents/**` (other than none), hooks or product code; adding new rules.
- Dependencies / data / security constraints: `CLAUDE.md` is a merge hard stop (`.claude/hooks/guard.mjs`) — Rafał merges.
- Authorized deploy: develop → staging CI; automatic release PR; main only by Rafał
- Required check classes / commands: `check:gate`.

## Acceptance (freeze before implementation)

- AC-1: Project identity, project map/pointers (`README.md`, `PARITY.md`, `spikes/ledger-d1/README.md`, `docs/agents/README.md`, `SDLC.md`) stay bare at the top; relevant-to-every-task rules (secrets never read, SDLC pointer) stay bare.
- AC-2: Each domain rule sits in its own `<important if="...">` block with a narrow trigger: money/ledger, legacy/AGPL, git branches/PRs/worktrees, UI/shadcn, code comments, commands.
- AC-3: Every rule, path and command in the base `CLAUDE.md` (662d6e7) is present with unchanged meaning; a line-by-line mapping in the PR body proves it.
- AC-4: The file is no longer than base + 30% in words; no code snippets added.
- AC-5: `check:gate` results on head match the baseline (no new failures).

## Research decision

- Existing pattern; no research needed: the skill text defines the structure, and the source is a 17-line file.

## Implementation / tests / risks

1. Rewrite `CLAUDE.md` per AC-1..AC-4. 2. Run `check:gate`. Risk: a dropped rule — mitigated by AC-3 mapping.
