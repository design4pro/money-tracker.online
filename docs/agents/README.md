# Agent team

Claude Code in this repo runs as a team. The `lead` agent receives every task and hands its steps to specialists.
Definitions live in `.claude/agents/`; the project setting `"agent": "lead"` in `.claude/settings.json` makes the
lead the main thread (subagents cannot start other subagents, so the lead has to be the main thread).

| Agent         | Model  | Does                                                                                                 | Writes                                       |
| ------------- | ------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `lead`        | opus   | Classifies the task, picks the pipeline, briefs specialists, reports                                 | nothing                                      |
| `researcher`  | sonnet | Docs (Cloudflare, context7), codebase, legacy, web, Sentry                                           | nothing                                      |
| `planner`     | opus   | Implementation plan                                                                                  | `docs/plans/<slug>.md`                       |
| `porter`      | sonnet | Maps `legacy/moneymatter` features to the port                                                       | nothing                                      |
| `designer`    | opus   | Shapes UI before build, builds and polishes the visual layer (Impeccable, Taste, Awwwards, Hallmark) | `apps/web/src` UI, `PRODUCT.md`, `DESIGN.md` |
| `implementer` | sonnet | Code, test first, runs the check gate (opus for ledger/DO/migrations)                                | product code                                 |
| `tester`      | sonnet | vitest + Playwright e2e, full gate, browser checks                                                   | tests                                        |
| `verifier`    | opus   | Independent review against the plan and repo rules; PASS/FAIL                                        | nothing                                      |
| `ui-critic`   | opus   | Design review of the rendered UI: phone/desktop, light/dark, a11y, `/impeccable critique`, `/jury`   | `.design-review/` only                       |
| `deployer`    | sonnet | Commit, push branch, PR, CI, merge risk, low-risk merge to staging, staging deploy, Sentry check     | git, PRs, staging                            |
| `retro`       | sonnet | Retrospective per feature or per day of merged PRs, or for an abandoned task                         | `docs/agents/retros/`, `LEARNINGS.md`        |
| `improver`    | opus   | Turns repeated lessons into prompt, hook or skill changes (own PR)                                   | `.claude/**`, `CLAUDE.md`, this folder       |

## Pipelines

- Question: `researcher` when sources are needed.
- Small fix: `implementer` → `verifier` → `deployer`.
- Feature or bug: `researcher`? → `planner` → `implementer` → `tester` → `verifier` (at most two fix rounds; after
  that the lead asks you whether to review again or skip to the PR) → `deployer`.
- Port: `porter` → `planner` → `implementer` → `tester` → `verifier` → `deployer`.
- UI change: `designer` shapes after `planner`, polishes after `implementer`; `ui-critic` runs next to `verifier`.
- Small visual fix: `designer` → `ui-critic` + `verifier` → `deployer`.
- Design pass: `ui-critic` full review → `designer` → `ui-critic`.
- `deployer` in a pipeline: open PR → CI → merge-risk → merge to `staging` if low, else the lead asks you. The lead
  reports each merge with its risk block.
- Branches: cut from `origin/staging`, PRs target `staging`. Merging into (or pushing to) `staging` deploys staging
  through GitHub Actions. `main` only receives PRs from `staging`.
- Release: `deployer` checks staging (smoke e2e, Sentry) and opens the `staging` → `main` PR; you merge it with a
  merge commit, and production is run by you.
- After merges: one `retro` per feature or per day, covering all PRs merged since the last one, in one PR. No retro
  for docs-only or agent-only PRs. When a lesson repeats: `improver`.

## Guardrails

`.claude/hooks/guard.mjs` runs before every Bash call and blocks production deploys (`wrangler deploy` without
`--env staging`, the `deploy` scripts), production secrets, remote production D1, pushes to `main`, force pushes, PR
approvals and every PR merge except the gated one below. Run those yourself. `node .claude/hooks/guard.test.mjs`
checks these rules against fixtures (with a fake `gh` on PATH); run it after every hook edit, with the old hook's path
as an argument to confirm nothing it blocked now passes (cases marked `FIXED` are text the old hook blocked by mistake,
`GATED` the merges the gate allows).

Agents that run the app each use their own port from `.claude/skills/dev-port/` (one range per role; 5173 stays
yours). Its script only hands out a port that nothing answers on, so an agent never reuses another agent's server,
and lists that port in the worktree's git-ignored `apps/api/.dev.vars`. No hook checks this. Reviewers get a worktree, a running server and seeded data in one command from
`.claude/skills/review-env/`.

Agents drive browsers with headless Playwright only (the Playwright MCP, scripts or e2e), never the in-app browser
pane or Claude in Chrome, unless you ask the lead to let you watch.

## Agent merges

Agents merge into `staging` only, and only at low merge risk. The `deployer` merges when the lead's brief says so,
after CI is green and the verifier (and the ui-critic, for UI changes) passed. It then posts the `merge-risk` skill's
assessment (`.claude/skills/merge-risk/`) as a PR comment. The guard hook allows `gh pr merge <n> --merge` alone in
its Bash call, when the PR's base is `staging` and the gh user's latest merge-risk comment says `low` for the current
head commit. It also checks that no changed file is a hard stop. Hard stops always go to you:

- D1 migrations (`**/migrations/**`)
- auth: `packages/auth/**`, `apps/api/src/middleware/auth.ts`, `packages/db/src/schema/auth.ts`
- secrets and bindings: `**/wrangler.*`, `**/.dev.vars*`
- `.claude/hooks/**` and `.claude/settings.json`
- CI: `.github/workflows/**`, `.github/actions/**`
- renamed files, and anything into `main`

Squash, rebase, `--admin`, `--auto`, merges through `gh api` and approvals stay blocked. You can always override: say
hold and the lead briefs no merge; anything above low risk waits for you.

## Running

- Normal session in this repo: the lead is on by default.
- One specialist directly: `claude --agent implementer` (or `tester`, `researcher`, …).
- Lead off for a session: `claude --agent claude`, or set `"agent"` in your `.claude/settings.local.json`.

## Learning loop

`retro` writes `retros/YYYY-MM-DD-<slug>.md` and adds lessons to `LEARNINGS.md`. The lead reads `LEARNINGS.md` at the
start of each task. `improver` acts on lessons seen twice or more and opens a PR for you to review.

## Tools

Plugins enabled in `.claude/settings.json` supply the MCP servers and skills: Cloudflare (docs, API, `wrangler`,
`durable-objects`, `workers-best-practices`), Playwright, Chrome DevTools, Sentry, and Matt Pocock's skills (`tdd`,
`code-review`, `diagnosing-bugs`, `codebase-design`, `domain-modeling`, `pr`, `writing-for-agents`). `.mcp.json` adds
context7 for library docs. Impeccable comes from the `pbakaus/impeccable` marketplace, declared in
`.claude/settings.json`; Taste Skill (`design-taste-frontend`), `awwwards`, `jury` and `hallmark` are user-level skills, so
the UI agents expect them in `~/.claude/skills`.
