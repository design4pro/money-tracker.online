# Working with agents

Claude Code runs the `lead` agent by default (`.claude/settings.json`). Five roles live in `.claude/agents/`:

| Agent         | Does                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------- |
| `lead`        | Decides whether a task needs a plan, delegates, reports, merges green PRs into `develop`.    |
| `planner`     | Larger features and ports from `legacy/moneymatter`: writes a short plan in `docs/plans/`.   |
| `implementer` | Code with unit tests (and e2e for UI/API flows), runs the checks, opens the PR.              |
| `designer`    | UI look and feel in `apps/web` and `apps/site`, following `PRODUCT.md`, `DESIGN.md`, shadcn. |
| `reviewer`    | One pass over a PR diff; returns approve or a short must-fix list.                           |

## Flow

task -> optional plan -> implement with tests -> checks -> PR -> CI green -> review if non-trivial -> merge to `develop`.

- Checks: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus e2e for UI or API changes (skill `dev-port` gives a free port per worktree).
- Branches are cut from `origin/develop` in a worktree under `../money-tracker.online.worktrees/`; PRs go into `develop`, and merging deploys staging.
- Release: the automatic `develop` -> `main` PR is merged by a maintainer; production CI deploys.
- Agents never merge to `main` and never run manual deploys.

## Skill configuration

Per-repo configuration read by the engineering skills:

- [`issue-tracker.md`](issue-tracker.md): issues live in GitHub Issues, managed with the `gh` CLI.
- [`triage-labels.md`](triage-labels.md): mapping of the five triage roles to this repo's labels.
- [`domain.md`](domain.md): where the skills find the glossary and ADRs (single context).
