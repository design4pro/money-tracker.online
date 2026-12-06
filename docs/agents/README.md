# Working with agents

Claude Code runs the `matt` agent by default (`.claude/settings.json`). `matt` is an orchestrator modelled on Matt Pocock's skills: it classifies a task, routes it through one subagent per phase, relays question rounds to the user, and merges green PRs into `develop`. Fourteen agents live in `.claude/agents/`.

## Roles

| Agent             | Phase                  | Does                                                                                                        |
| ----------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `matt`            | orchestrator           | Main thread. Routes, relays question rounds, applies auto-accept, merges green PRs into `develop`.          |
| `wayfinder`       | huge, foggy efforts    | Charts and works a map of decision tickets on GitHub Issues, one ticket per run. Round-based HITL.          |
| `griller`         | idea with open choices | Interviews in rounds; leaves a paper trail in `GLOSSARY.md`, `docs/adr/` and `docs/plans/<slug>.grill.md`.  |
| `researcher`      | facts outside the repo | Cited findings in `docs/research/<slug>.md`. AFK.                                                           |
| `prototyper`      | runnable answer needed | Throwaway prototype on a `prototype/<name>` branch. HITL via preview.                                       |
| `spec-writer`     | decided work           | Short mode: `docs/plans/<slug>.md`. Full mode: spec issue labelled `ready-for-agent`.                       |
| `ticket-splitter` | multi-session build    | Tracer-bullet sub-issues of the spec with native blocking edges.                                            |
| `implementer`     | build                  | Test-first code, self-review, checks, PR into `develop`.                                                    |
| `bug-diagnoser`   | hard bugs              | Tight red feedback loop first, then fix with regression test and PR.                                        |
| `reviewer`        | review                 | One pass over a PR on Standards and Spec axes; `APPROVE` or must-fix list.                                  |
| `triager`         | incoming issues        | Proposes labels and agent briefs; applies them only after the user confirms.                                |
| `architect`       | codebase health        | Ranked deepening opportunities. Proposes only.                                                              |
| `retro`           | after a build          | Ranked improvements to the agent environment (pointers, lint rules, CI jobs, standards). Never local hooks. |
| `designer`        | UI                     | Look and feel in `apps/web` and `apps/site`, following `PRODUCT.md`, `DESIGN.md`, shadcn.                   |

## Flow

Main flow, idea to ship:

```
griller (rounds) -> [prototyper | researcher as needed] -> spec-writer
   -> one session:  implementer -> reviewer -> merge into develop
   -> multi-session: ticket-splitter -> implementer per ready ticket (parallel worktrees,
                     ticket PRs into integration branch feat/<slug>, each reviewed and merged
                     by matt) -> reviewer -> one PR feat/<slug> into develop
```

Tiny and clear tasks skip straight to `implementer`. UI look and feel goes to `designer`. `retro` closes the loop after a build that went sideways.

On-ramps that merge onto the main flow:

- **Incoming issues**: `triager` -> user confirms labels -> `ready-for-agent` issues enter at `spec-writer` or `implementer`.
- **Bugs**: obvious cause -> `implementer` (failing test first); hard, flaky or a regression -> `bug-diagnoser`, then `retro`.
- **Huge and foggy**: `wayfinder` charts a map and resolves one decision ticket per run (research tickets in parallel via `researcher`); when the map is clear, `spec-writer` full mode collapses it into a spec.
- **Spare time**: `architect` surfaces deepening opportunities; a chosen one enters at `griller`.

### Question rounds and auto-accept

`griller` and `wayfinder` cannot ask the user, and subagents cannot be resumed. Each run reads its state from files and issues, writes what it settled, and returns one numbered round of questions. Every question has a recommended answer and the tags `door: one-way|two-way`, `confidence: high|low`, `touches: <area>|none`. `matt` relays the round and starts a fresh run with the answers.

`matt` defaults to `auto` mode (say "ask me" to get every round yourself). In `auto` it accepts recommendations, except questions that are one-way, low-confidence, touch money amounts, the ledger or `LedgerDO`, D1 schema, auth or pricing, or contradict an ADR; those escalate together in one round. Accepted decisions are recorded with `(auto-accepted)` and listed to you before `spec-writer` runs so you can overturn any. Wayfinder prototype tickets always go to you.

### Task branch

When grilling or spec work starts, `matt` creates and pushes one task branch `<feat|fix|chore>/<slug>` from `origin/develop` and names it in every brief. `griller`, `wayfinder` and `spec-writer` commit and push their paper trail (GLOSSARY, ADRs, `<slug>.grill.md`, `docs/plans/<slug>.md`) to it, and `implementer` works on a worktree tracking it, so docs and code ship in one PR. Worktrees live at `../money-tracker.online.worktrees/<slug>`: an existing one is reused (`git -C <path> pull --ff-only`), otherwise `git fetch origin <branch>` and `git worktree add <path> <branch>`; docs agents leave it in place for the next run. For multi-session builds the task branch is the integration branch `feat/<slug>`: ticket PRs go into it, `matt` merges them after a `reviewer` pass, then opens one PR into `develop`.

### Delivery rules

- Checks: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus e2e for UI or API changes (skill `dev-port` gives a free port per worktree).
- Branches are cut from `origin/develop` in a worktree under `../money-tracker.online.worktrees/`; PRs go into `develop` (ticket PRs into the integration branch `feat/<slug>`), and merging deploys staging.
- Release: the automatic `develop` -> `main` PR is merged by a maintainer; production CI deploys.
- `matt` merges into `develop` and into its own integration branches; agents never merge to `main` and never run manual deploys.
- There are no local guardrails (pre-commit or Claude Code hooks). Mechanical rules become lint rules or CI jobs in `.github/workflows/ci.yml`.

### Labels

Wayfinder maps and tickets carry only `wayfinder:` labels: `wayfinder:map`, `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, `wayfinder:task`.

### Skills

Agents preload model-invocable skills from the `mattpocock-skills` plugin by their namespaced names (`skills: - mattpocock-skills:tdd`). Skills marked `disable-model-invocation` upstream cannot be preloaded, so their procedure is condensed, adapted to this repo, in the body of the agent that uses it.

## Skill configuration

Per-repo configuration read by the engineering skills:

- [`issue-tracker.md`](issue-tracker.md): issues live in GitHub Issues, managed with the `gh` CLI.
- [`triage-labels.md`](triage-labels.md): mapping of the five triage roles to this repo's labels.
- [`domain.md`](domain.md): where the skills find the glossary and ADRs (single context).

## Credits

The orchestration and the phase agents are adapted from [mattpocock/skills](https://github.com/mattpocock/skills) (MIT), in particular ask-matt, wayfinder, grill-with-docs, to-spec, to-tickets, implement, diagnosing-bugs, triage, retro and improve-codebase-architecture. Each agent that condenses a skill says which one in its body.
