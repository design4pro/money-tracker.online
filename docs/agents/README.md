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
- Feature or bug: `researcher`? → `planner` → `implementer` → `tester` → `verifier` (review rounds below) →
  `deployer`.
- Port: `porter` → `planner` → `implementer` → `tester` → `verifier` → `deployer`.
- UI change: `designer` shapes after `planner`, polishes after `implementer`; `ui-critic` runs next to `verifier`.
- Small visual fix: `designer` → `ui-critic` + `verifier` → `deployer`.
- Design pass: `ui-critic` full review → `designer` → `ui-critic`.
- `deployer` in a pipeline: open PR → CI → merge-risk → merge to `staging` if low with no ⚠️, else the lead asks you
  with the assessment. The lead reports each merge with its risk block.
- Branches: cut from `origin/staging`, PRs target `staging`. Merging into `staging` deploys staging through GitHub
  Actions; the hook blocks agent pushes to `staging`. `main` only receives PRs from `staging`.
- Release: `deployer` checks staging (smoke e2e, Sentry) and opens the `staging` → `main` PR; you merge it with a
  merge commit, and production is run by you.
- After merges: one `retro` per feature or per day, covering all PRs merged since the last one, in one PR. No retro
  for docs-only or agent-only PRs. The retro PR goes `retro` → `verifier` (facts and `LEARNINGS.md` format) →
  `deployer` gated merge, like any other PR; only you can waive a review, and then you merge. When a lesson repeats:
  `improver`.

## Guardrails

`.claude/hooks/guard.mjs` runs before every Bash call and blocks production deploys (`wrangler deploy` without
`--env staging`, the `deploy` scripts), production secrets, remote production D1, pushes to `main`, force pushes, PR
approvals and every PR merge except the gated one below. Run those yourself. `node .claude/hooks/guard.test.mjs`
checks these rules against fixtures (with a fake `gh` on PATH); run it after every hook edit, with the old hook's path
as an argument to confirm nothing it blocked now passes (cases marked `FIXED` are text the old hook blocked by mistake,
`GATED` the merges the gate allows).

Agents that run the app each use their own port from `.claude/skills/dev-port/` (one range per role; 5173 stays
yours). Its script only hands out a port that nothing answers on, so an agent never reuses another agent's server,
and lists that port in the worktree's git-ignored `apps/api/.dev.vars`. No hook checks this. Reviewers get a worktree,
a running server and seeded data in one command from `.claude/skills/review-env/`, and use only the worktrees and
servers they created; `review-env` writes an owner marker into each worktree and refuses any path it did not make for
that role.

Review rounds: two. The first brief to the `verifier` and `ui-critic` lists every class of check the change needs, so a
later round never widens the scope. When round 2's findings are narrowing (no new class of problem, no new blocker),
the lead may grant one third round and tells you it did and why; otherwise, or when that round fails, it asks you,
listing each open finding and what nobody re-reviewed. A change to `.claude/hooks/` gets one round, then merges with its
known limits written in the PR.

Agents drive browsers with headless Playwright only (the Playwright MCP, scripts or e2e), never the in-app browser
pane or Claude in Chrome, unless you ask the lead to let you watch.

## Agent merges

Agents merge into `staging` only, and only at low merge risk with no ⚠️ category. The `deployer` merges when the
lead's brief says so, after CI is green and the verifier (and the ui-critic, for UI changes) passed. It then posts the
`merge-risk` skill's assessment (`.claude/skills/merge-risk/`) as a PR comment whose first line is
`<!-- merge-risk: low warn=0 sha=<head sha> -->`, where `warn` counts the ⚠️ verdicts. One ⚠️ can still score low
(Rollback ⚠️ alone is 1.40), so the gate needs `warn=0` too. The guard hook allows only
`gh pr merge <n> --merge --match-head-commit <head sha>`, alone in its Bash call. It checks that the PR's base is
`staging`, the SHA is the current head, and the gh user's latest merge-risk comment is `low warn=0` for that head. It
also checks that no changed file is a hard stop. Anything with a ⚠️, and every hard stop, goes to you with the
assessment. Hard stops:

- D1 migrations (`**/migrations/**`)
- auth: `packages/auth/**`, `apps/api/src/middleware/auth.ts`, `packages/db/src/schema/auth.ts`,
  `apps/web/src/lib/auth-client.ts`
- secrets and bindings: `**/wrangler.*`, `**/.dev.vars*`
- deploy and build config: root and `apps/*/package.json` (the deploy scripts), `pnpm-lock.yaml`, `turbo.json`,
  `apps/*/{vite,astro}.config.*`
- `.claude/hooks/**`, `.claude/agents/**`, `.claude/skills/**`, `.claude/settings.json` and
  `.claude/settings.local.json`
- `.github/**`: CI, Dependabot and templates
- renamed files, and anything into `main`

The gh user's latest comment that mentions `merge-risk` must start with that exact line; any other form blocks. Squash,
rebase, `--admin`, `--auto`, approvals, `gh pr edit --base`, `gh alias set` and `import`, and pushes to `main` or
`staging` stay blocked. So do `gh api` writes to merge, review, PR and ref endpoints, GraphQL other than one literal
query without `$` or a mutation, and gh commands whose first three words hold `$`, a backtick or a glob. You can always
override: say hold and the lead briefs no merge; anything above low risk, or with a ⚠️, waits for you.

Known limits. The hook is a guardrail against agent mistakes, not a sandbox: it reads command text, so a determined
caller can get past it. It does not see:

- shell variables, escapes, `eval`, `sh -c` and pipes that build `gh pr merge` or `gh api` text at run time (it blocks
  the plain forms of each, and `$` in gh's first three words, not every construction);
- interpreters such as `node -e` or `python -c` that run gh or git;
- gh aliases already in your gh config (`gh <alias>`) and gh extensions;
- GraphQL read from a file in a form it does not parse (it blocks `-F query=@file` and `--input`);
- the base branch between its check and the merge: `gh pr edit --base`, `gh api` PR writes and GraphQL mutations are
  blocked, but a base change made by you, a run-time-built command or another tool in that window is not;
- `gh workflow run`, which can start any workflow, including deploys;
- files outside the hard-stop list that still touch auth, such as the `/api/auth` mount in `apps/api/src/app.ts`; the
  merge-risk Impact category covers it.

The agents share your gh login, so the comment check only proves the comment came from that login, not from the
`deployer`; a separate bot account with its own token would close this. The server-side fixes are yours:

- add "Require a pull request before merging" and the required status checks to the "Protect staging" ruleset;
- scope the staging `CLOUDFLARE_API_TOKEN` to the staging Workers and D1, so it cannot touch production;
- the deploy workflow is being hardened separately, in `chore/staging-deploy-pinned`.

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
