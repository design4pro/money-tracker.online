# Working with agents

Claude Code runs the `matt` agent by default (`.claude/settings.json`). `matt` is an orchestrator modelled on Matt Pocock's skills: it classifies a task, routes it through one subagent per phase, relays question rounds to the user, runs approved work to the end, and merges green PRs into `develop`. Fourteen agents live in `.claude/agents/`.

## Naming

Agent names never reuse a skill name, so "run the `wayfinder` skill" and "run `cartographer`" are never ambiguous. Skills are written as skills (`mattpocock-skills:research`), agents by the names below.

| Agent          | Skill                         |
| -------------- | ----------------------------- |
| `cartographer` | `wayfinder`                   |
| `interviewer`  | `grilling`, `grill-with-docs` |
| `scout`        | `research`                    |
| `tinkerer`     | `prototype`                   |
| `screener`     | `triage`                      |
| `coach`        | `retro`                       |
| `detective`    | `diagnosing-bugs`             |

The GitHub labels `wayfinder:*` keep the skill's name: they are the skill's tracker convention, not an agent name.

## Roles

| Agent             | Phase                  | Does                                                                                                         |
| ----------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| `matt`            | orchestrator           | Main thread. Routes, relays question rounds, applies auto-accept, merges green PRs, ticks and closes issues. |
| `cartographer`    | huge, foggy efforts    | Charts and works a map of decision tickets on GitHub Issues, one ticket per run. Round-based HITL.           |
| `interviewer`     | idea with open choices | Interviews in rounds; leaves a paper trail in `GLOSSARY.md`, `docs/adr/` and `docs/plans/<slug>.grill.md`.   |
| `scout`           | facts outside the repo | Cited findings in `docs/research/<slug>.md`. AFK.                                                            |
| `tinkerer`        | runnable answer needed | Throwaway prototype on a `prototype/<name>` branch. HITL via preview.                                        |
| `spec-writer`     | decided work           | Short mode: `docs/plans/<slug>.md`. Full mode: spec issue labelled `ready-for-agent`.                        |
| `ticket-splitter` | multi-session build    | Tracer-bullet sub-issues of the spec with native blocking edges.                                             |
| `implementer`     | build                  | Test-first code, self-review, checks, PR into `develop`.                                                     |
| `detective`       | hard bugs              | Tight red feedback loop first, then fix with regression test and PR.                                         |
| `reviewer`        | review                 | One pass over a PR on Standards and Spec axes; `APPROVE` or must-fix list.                                   |
| `screener`        | incoming issues        | Proposes labels and agent briefs; applies them only after the user confirms.                                 |
| `architect`       | codebase health        | Ranked deepening opportunities. Proposes only.                                                               |
| `coach`           | after a build          | Ranked improvements to the agent environment (pointers, lint rules, CI jobs, standards). Never local hooks.  |
| `designer`        | UI                     | Look and feel in `apps/web` and `apps/site`, following `PRODUCT.md`, `DESIGN.md`, shadcn.                    |

## Flow

Main flow, idea to ship:

```
interviewer (rounds) -> [tinkerer | scout as needed] -> spec-writer
   -> one session:  implementer -> reviewer -> merge into develop
   -> multi-session: ticket-splitter -> implementer per ready ticket (parallel worktrees,
                     ticket PRs into integration branch feat/<slug>, each reviewed and merged
                     by matt) -> reviewer -> one PR feat/<slug> into develop
```

Tiny and clear tasks skip straight to `implementer`. UI look and feel goes to `designer`. `coach` closes the loop after a build that went sideways.

On-ramps that merge onto the main flow:

- **Incoming issues**: `screener` -> user confirms labels -> `ready-for-agent` issues enter at `spec-writer` or `implementer`.
- **Bugs**: obvious cause -> `implementer` (failing test first); hard, flaky or a regression -> `detective`, then `coach`.
- **Huge and foggy**: `cartographer` charts a map and resolves one decision ticket per run (research tickets in parallel via `scout`); when the map is clear, `spec-writer` full mode collapses it into a spec.
- **Spare time**: `architect` surfaces deepening opportunities; a chosen one enters at `interviewer`.

### Question rounds and auto-accept

`interviewer` and `cartographer` cannot ask the user, and subagents cannot be resumed. Each run reads its state from files and issues, writes what it settled, and returns one numbered round of questions. Every question has a recommended answer and the tags `door: one-way|two-way`, `confidence: high|low`, `touches: <area>|none`. `matt` relays the round and starts a fresh run with the answers.

`matt` defaults to `auto` mode (say "ask me" to get every round yourself). In `auto` it accepts recommendations, except questions that are one-way, low-confidence, touch money amounts, the ledger or `LedgerDO`, D1 schema, auth or pricing, or contradict an ADR; those escalate together in one round. Accepted decisions are recorded with `(auto-accepted)` and listed to you before `spec-writer` runs, for information: work continues, and you can overturn any at any time. Wayfinder prototype tickets always go to you.

### Autonomy and progress

You approve the work once, by answering the question rounds (or by asking for work already decided). `matt` then runs spec, tickets, implementers, reviews, fixes and merges without further confirmation. For a large spec build it may also start extra sessions itself (`.claude/agents/matt.md`, Extra sessions). It stops only for escalated decisions you have not answered, deleting data or resources, and human-only steps; it never pushes to `main`, `develop` or `staging` or deploys manually, and merges into `main` only through the release PR.

Every `matt` report ends with a status line, `🟧 Status: <one word>. Next: <short next step>.`, preceded by the issue, stage, what is done and what remains; when `Finished` with nothing left in the task, `Next:` is a ready-to-paste prompt for the next planned task, or `No planned tasks left` (`.claude/agents/matt.md`, End-of-turn status line).

Spec and ticket issues carry checkboxes. After each merge, whoever merged, `matt` ticks the verified ticket boxes, closes finished tickets and ticks the matching spec boxes; the spec closes when the whole task is finished, post-deploy tickets included.

### Task branch

When grilling or spec work starts, `matt` creates and pushes one task branch `<feat|fix|chore>/<slug>` from `origin/develop` and names it in every brief. `interviewer`, `cartographer` and `spec-writer` commit and push their paper trail (GLOSSARY, ADRs, `<slug>.grill.md`, `docs/plans/<slug>.md`) to it, and `implementer` works on a worktree tracking it, so docs and code ship in one PR. Worktrees live at `../money-tracker.online.worktrees/<slug>`: an existing one is reused (`git -C <path> pull --ff-only`), otherwise `git fetch origin <branch>` and `git worktree add <path> <branch>`; docs agents leave it in place for the next run. For multi-session builds the task branch is the integration branch `feat/<slug>`: ticket PRs go into it, `matt` merges them after a `reviewer` pass, then opens one PR into `develop`.

### Delivery rules

- Checks run only through package.json scripts, never a command built on the fly: `pnpm check`, plus e2e for UI or API changes with `pnpm e2e:web <spec...>` and `pnpm e2e:site <spec...>` (each takes a free port per worktree), and `pnpm e2e:web:burn-in <spec...>` for a new or changed web spec (what CI's burn-in job runs). While building: `pnpm -F <pkg> test [file]` and `pnpm -F <pkg> typecheck`. A fresh worktree: `pnpm setup:worktree`. A check with no script gets one in a PR first.
- Branches are cut from `origin/develop` in a worktree under `../money-tracker.online.worktrees/`; PRs go into `develop` (ticket PRs into the integration branch `feat/<slug>`), and merging deploys staging.
- Release: `matt` merges the automatic `develop` -> `main` PR (merge commit) once its required checks and the staging deploy of its head are green; production CI deploys.
- `matt` merges into `develop` and into its own integration branches; the release PR is the only way anything it merges reaches `main`, and agents never run manual deploys.
- Every PR into `develop` carries the labels `auto-fix` and `auto-merge` from creation (agents open it with `gh pr create --label auto-fix --label auto-merge`; the release PR is the exception), and you do not monitor CI, merge PRs, tick boxes or close issues: `matt` does, with a background watch on each open PR.
- Every PR into `develop` gets Auto-fix and auto-merge without a prompt: `matt` binds it to the desktop app's Auto-fix when it opens, turns on auto-merge (`--squash`; `--merge` for a PR that merges `main` into `develop`) at once for trivial PRs and after `reviewer` APPROVE for non-trivial ones, and merges it itself once checks are green. You are not asked to merge, to say when CI is green, or to start the next obvious step. When the release PR conflicts with `develop`, `matt` resolves it through a `chore/` PR.
- There are no local guardrails (pre-commit or Claude Code hooks). Mechanical rules become lint rules or CI jobs in `.github/workflows/ci.yml`.

### Labels

The `cartographer` maps and tickets carry only `wayfinder:` labels (the `wayfinder` skill's tracker convention, kept as is): `wayfinder:map`, `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, `wayfinder:task`.

### Skills

Agents preload model-invocable skills from the `mattpocock-skills` plugin by their namespaced names (`skills: - mattpocock-skills:tdd`). Skills marked `disable-model-invocation` upstream cannot be preloaded, so their procedure is condensed, adapted to this repo, in the body of the agent that uses it.

## Skill configuration

Per-repo configuration read by the engineering skills:

- [`issue-tracker.md`](issue-tracker.md): issues live in GitHub Issues, managed with the `gh` CLI.
- [`triage-labels.md`](triage-labels.md): mapping of the five triage roles to this repo's labels.
- [`domain.md`](domain.md): where the skills find the glossary and ADRs (single context).
- [`ticket-queue.md`](ticket-queue.md): which ticket is next, claiming it, and picking it up ("implement next").

## Credits

The orchestration and the phase agents are adapted from [mattpocock/skills](https://github.com/mattpocock/skills) (MIT), in particular ask-matt, wayfinder, grill-with-docs, to-spec, to-tickets, implement, diagnosing-bugs, triage, retro and improve-codebase-architecture. Each agent that condenses a skill says which one in its body.
