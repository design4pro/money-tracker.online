# Agent team

Claude Code in this repo runs as a team. The `lead` agent receives every task and hands its steps to specialists.
Definitions live in `.claude/agents/`; the project setting `"agent": "lead"` in `.claude/settings.json` makes the
lead the main thread (subagents cannot start other subagents, so the lead has to be the main thread).

The `lead` writes nothing. The table of specialists below is generated from their frontmatter and the lead's Team
table by `node .claude/skills/agent-docs/agent-docs.mjs --write`; edit those, not the table.

<!-- agent-docs:team:start -->

| Agent         | Model  | Tools (built-ins)                                                                    | MCP                                                           | Use it for                                                                             | Writes                                       |
| ------------- | ------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------- |
| `researcher`  | sonnet | Read, Grep, Glob, Bash, WebSearch, WebFetch, Skill, ToolSearch                       | context7 (T0), cloudflare (T0, 2 tools), sentry (T0, 8 tools) | Facts, docs, library/API behaviour, prior art, options with a recommendation           | nothing                                      |
| `planner`     | opus   | Read, Grep, Glob, Bash, Write, Skill                                                 | none                                                          | A written plan in `docs/plans/<slug>.md` for anything bigger than a one-file fix       | `docs/plans/<slug>.md`                       |
| `porter`      | sonnet | Read, Grep, Glob, Bash                                                               | none                                                          | Mapping logic in `legacy/moneymatter` to its target in `apps/*` or `packages/*`        | nothing                                      |
| `designer`    | opus   | Read, Edit, Write, Bash, Grep, Glob, Skill, TodoWrite, ToolSearch, Monitor, TaskStop | context7 (T0), shadcn (T0), playwright (T0/T1, 22 tools)      | Look and feel: shapes the UI before it is built, builds and polishes the visual layer  | `apps/web/src` UI, `PRODUCT.md`, `DESIGN.md` |
| `implementer` | sonnet | Read, Edit, Write, Bash, Grep, Glob, Skill, ToolSearch                               | context7 (T0)                                                 | Writing code from a plan, test first                                                   | product code                                 |
| `tester`      | sonnet | Read, Edit, Write, Bash, Grep, Glob, Skill, TodoWrite, ToolSearch, Monitor, TaskStop | context7 (T0), playwright (T0/T1, 22 tools)                   | Unit (vitest, workers pool) and e2e (Playwright) tests; running the full check gate    | tests                                        |
| `verifier`    | opus   | Read, Grep, Glob, Bash, Skill, ToolSearch                                            | context7 (T0)                                                 | Independent review of the diff against the plan and repo rules; pass/fail              | nothing                                      |
| `ui-critic`   | opus   | Read, Write, Bash, Grep, Glob, Skill, ToolSearch, Monitor, TaskStop                  | playwright (T0/T1, 22 tools)                                  | Independent design review of the rendered UI (phone/desktop, light/dark); pass/fail    | `.design-review/` only                       |
| `deployer`    | sonnet | Read, Bash, Grep, Glob, Skill, ToolSearch, Monitor, TaskStop                         | sentry (T0, 5 tools)                                          | Commit, push, open the PR, watch CI, score merge risk, merge low-risk PRs to develop   | git, PRs, develop                            |
| `retro`       | sonnet | Read, Grep, Glob, Bash, Write, Edit                                                  | none                                                          | Retrospective per feature or per day of merged PRs; updates `docs/agents/LEARNINGS.md` | `docs/agents/retros/`, `LEARNINGS*.md`       |
| `improver`    | opus   | Read, Grep, Glob, Edit, Write, Bash, Skill                                           | none                                                          | Repeated lessons into `.claude/`, `CLAUDE.md` or `docs/agents/` changes only (own PR)  | `.claude/**`, `CLAUDE.md`, `docs/agents/`    |

<!-- agent-docs:team:end -->

## Operating contract

Read [SDLC.md](SDLC.md) first. It owns contract/scope, baseline, findings, the shared two-repair budget, SHA-bound verification and CI-only deployment. Templates are in `templates/`. Communicate with Rafał in Polish.

## Pipelines

- Question: `researcher` when sources are needed.
- Small fix: `implementer` → `verifier` → `deployer`.
- Feature or bug: `researcher`? → `planner` → `implementer` → `tester` → `verifier` (bounded repairs in SDLC.md) →
  `deployer`.
- Port: `porter` → `planner` → `implementer` → `tester` → `verifier` → `deployer`.
- UI change: `designer` shapes after `planner`, polishes after `implementer`; `ui-critic` runs next to `verifier`.
- Small visual fix: `designer` → `ui-critic` + `verifier` → `deployer`.
- Design pass: `ui-critic` full review → `designer` → `ui-critic`.
- `deployer` in a pipeline: open PR → CI → merge-risk → merge to `develop` if low with no ⚠️, else the lead asks you
  with the assessment. The lead reports each merge with its risk block.
- Branches: cut from `origin/develop`, PRs target `develop`. Merging into `develop` deploys staging through GitHub
  Actions; the hook blocks agent pushes to `develop`. `main` only receives the automatic release PR from `develop`.
- Release: `deployer` checks staging (smoke e2e; Sentry, or `not wired` until an app reports to it) and checks the
  automatic `develop` → `main` PR; only Rafał merges it with a merge commit, triggering `deploy-production.yml` through environment `production`.
- After merges: one `retro` per feature or per day, covering all PRs merged since the last one, in one PR. No retro
  for docs-only or agent-only PRs. The retro PR goes `retro` → `verifier` (facts and `LEARNINGS.md` format) →
  `deployer` gated merge, like any other PR; only you can waive a review, and then you merge. When a lesson repeats:
  `improver`.

## Guardrails

`.claude/hooks/guard.mjs` runs before every Bash call and blocks manual deploys in every environment (dry-run bundling excepted), production secrets, remote D1, pushes to `main`, force pushes, PR
approvals and every PR merge except the gated one below. It also blocks, in your sessions too:

- destructive git in a primary checkout (not a linked worktree), or with `--work-tree` set: `reset --hard`, `clean`
  without `-n`, `checkout` or `restore` of the working tree, `switch -f`, `stash drop` and `clear`; and anywhere,
  `branch -D`, `worktree remove --force` and remote branch deletes (`push --delete`, `-d`, `:<branch>`);
- `wrangler … delete` in every environment, wherever `delete` falls among its words;
- every gh command off a reviewed list (`gh pr create|view|list|diff|checks|comment|ready|edit` and the gated merge,
  `gh run view|list|watch|rerun|download`, `gh repo view`, `gh auth status`, `gh issue view|list`, `gh release view`,
  `gh workflow view|list`, `gh secret list`), every `gh api` call other than a GET or a GraphQL query, and printing
  the gh token;
- any command that names a secret file in any case or brace form (`.dev.vars*`, `.env*` other than `*.example`,
  `*.sample` and `*.template`, and gh, wrangler or ssh credentials) as a shell word, so a quoted regex is one word,
  except `ls`, `test`, `[`, `stat`, `rm`, `cp` onto it, `git check-ignore`, `find` by name without `-exec` or
  `-delete` and not inside `$(…)` or backticks, and `git commit -m` or `gh pr create|comment|edit --body|--title`
  text; also redirects from one, and `xargs` over their names;
- a pipe into a shell or `xargs` when the pipeline names a push or a gh merge, and in a primary checkout a pipe into a
  shell or `xargs` git. A later stage counts when a shell (`sh`, `bash`, `zsh`, `dash`, `ksh`, `csh`, `fish`, `pwsh`,
  `busybox`, `eval`, `source`, `.` and the like) is any of its words, whatever wrapper runs it, unless the stage
  starts with a filter that runs nothing (`grep`, `head`, `tail`, `wc`, `cut`, `tr`, `uniq`, `jq`, `cat`, `column`,
  `nl`) and holds no substitution;
- `WorktreeCreate` routes `claude --worktree` and subagent isolation to the sibling worktree folder from `origin/develop`. `WorktreeRemove` retains all worktrees for owner cleanup; it never deletes files or branches.

Text in single quotes, and a heredoc with a quoted delimiter (`<<'EOF'`) that does not feed a shell, is data: a PR body
or commit message may name a blocked command. Double quotes, unquoted heredocs, `$(…)` and backticks are still read.
Each block meant for you ends with "You can run it yourself with `! <command>`". `node .claude/hooks/guard.test.mjs`
checks these rules against fixtures (with a fake `gh` on PATH); run it after every hook edit, with the old hook's path
as an argument to confirm nothing it blocked now passes (cases marked `FIXED` are text the old hook blocked by
mistake, `GATED` the merges the gate allows).

Agents that run the app each use their own port from `.claude/skills/dev-port/` (one range per role; 5173 stays
yours). Its script only hands out a port that nothing answers on, so an agent never reuses another agent's server,
and lists that port in the worktree's git-ignored `apps/api/.dev.vars`. No hook checks this. Reviewers get a worktree,
a running server and seeded data in one command from `.claude/skills/review-env/`, and use only the worktrees and
servers they created; `review-env` writes an owner marker into each worktree and refuses any path it did not make for
that role.

Review and repair policy: `SDLC.md` — first assessment, then at most two focused repair/reassessment cycles shared
across code, UI, tests and CI. Persist the counter before fixes; resume never resets it. No hook exception. After
exhaustion stop blocked with evidence, last SHA and concrete options. Every new commit invalidates earlier PASS.

Every agent has a `tools:` allowlist, so an MCP server it does not name, user-level servers included, stays out of its
reach. `.claude/skills/agent-handoff/mcp.md` sorts MCP tools into tiers: T0 read-only (context7, the shadcn registry,
Cloudflare docs, Sentry and Playwright reads), T1 local and reversible (the headless Playwright server's page actions,
granted by name), and T2 yours only (the Cloudflare API `execute` tool, Sentry writes, Polar, the terminal server, the
headed browser servers, the in-app browser pane, Claude in Chrome and computer use). Agents get T0 and T1 only;
`agent-docs.mjs --check` fails when an agent grants a T2 or an unlisted tool, or has no allowlist. MCP tool calls do not
pass through the hook, which sees Bash and Agent calls only, so the allowlists are the control; the proposed `deny`
entries below back them up for the terminal, Cloudflare `execute` and Polar servers. Subagents drive browsers with headless Playwright only (the Playwright MCP, scripts or
e2e), with no exception. Known limit: the lead has no browser tool either, so you cannot watch an agent browse yet.

Permissions: in bypass mode, which you use, only `deny` rules and hooks bind. `ask` rules do nothing there, and a
`Read(...)` deny covers the Read, Edit and Write tools, not Bash. Agents may not edit `.claude/settings.json`
permissions, so the `deny` list and the `Agent|Task` hook matcher in `OPTIMIZATION.md` are yours to apply; every entry
binds you too. After a change to them, run `check:permissions` (`.claude/skills/agent-handoff/checks.md`).

## Agent merges

Agents merge into `develop` only, and only at low merge risk with no ⚠️ category. The `deployer` merges when the
lead's brief says so, after CI is green and the verifier (and the ui-critic, for UI changes) passed. It then posts the
`merge-risk` skill's assessment (`.claude/skills/merge-risk/`) as a PR comment whose first line is
`<!-- merge-risk: low warn=0 sha=<head sha> -->`, where `warn` counts the ⚠️ verdicts. One ⚠️ can still score low
(Rollback ⚠️ alone is 1.40), so the gate needs `warn=0` too. The guard hook allows only
`gh pr merge <n> --merge --match-head-commit <head sha>`, alone in its Bash call. It checks that the PR's base is
`develop`, the SHA is the current head, and the gh user's latest merge-risk comment is `low warn=0` for that head. It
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
- `CLAUDE.md`, `.mcp.json`, `.agents/**`, `legacy/**`, `NOTICE.md`, `LICENSING.md`, `LICENSE`
- renamed files, and anything into `main`

The gh user's latest comment that mentions `merge-risk` must start with that exact line; any other form blocks. Squash,
rebase, `--admin`, `--auto`, approvals, `gh pr edit --base`, `gh alias set` and `import`, and pushes to `main`, `develop` or frozen
`staging` stay blocked. So do `gh api` writes, GraphQL other than one literal
query without `$` or a mutation, and gh commands whose first three words hold `$`, a backtick or a glob. You can always
override: say hold and the lead briefs no merge; anything above low risk, or with a ⚠️, waits for you.

Known limits. The hook is a guardrail against agent mistakes, not a sandbox: it reads command text, so a determined
caller can get past it. The Claude Code sandbox is the runtime control for what follows. The hook does not see:

- shell variables, escapes, `eval`, `sh -c` and pipes that build `git push`, `gh pr merge` or `gh api` text at run
  time (it blocks the plain forms of each, and `$` in gh's first three words, not every construction);
- other pipes into a shell or `xargs` in a linked worktree; pipes into an interpreter (`python3`, `node`, `perl`) or
  into a shell named by a variable (`| $SHELL`); git that `xargs` or `find -exec` runs without a pipe, in a
  primary checkout too; and quoted text, or a quoted heredoc, that `watch`, `su`, `script`, `parallel`, `ssh` or a
  similar wrapper runs as a command;
- a `case` pattern's `)` inside `$(…)`, which ends the substitution early, so the rest of it is read as plain text;
- interpreters such as `node -e` or `python -c` that run gh or git;
- gh aliases and extensions run through anything but a `gh` word (with `gh` as the command, the allowlist blocks them);
- GraphQL read from a file in a form it does not parse (it blocks `-F query=@file` and `--input`);
- the base branch between its check and the merge: `gh pr edit --base`, `gh api` PR writes and GraphQL mutations are
  blocked, but a base change made by you, a run-time-built command or another tool in that window is not;
- secret reads it cannot see by name: `grep -r` or `rg` over a folder, interpreters, a list of names fed to `xargs`
  from a file, names `find` prints to a loop such as `while read`, and globs past their fixed prefix;
- destructive git it does not list (`checkout <ref> <path>` without `--`, `update-ref -d`, `reflog expire`,
  `gc --prune`), and `GIT_DIR` and similar set in an earlier call; the primary-checkout test needs git 2.31 or later;
- Cloudflare resources removed by a verb other than `delete`;
- that text in double quotes or an unquoted heredoc is prose: split at `;`, `|`, `&` or a newline, a piece that starts
  with a blocked command (a `gh` command off the list, a push to `main`) blocks the whole call, a grep pattern such as
  `"gh pr edit\|gh pr review"` included, so write such text in single quotes or `<<'EOF'`. A quoted string is one word
  for the secret rule: a name there blocks at the word's end (`"apps/api/.env"`) or as a `.ssh/` or
  `.wrangler/config/` path anywhere, and on any line of an unquoted heredoc; over 200 nested substitutions also block;
- files outside the hard-stop list that still touch auth, such as the `/api/auth` mount in `apps/api/src/app.ts`; the
  merge-risk Impact category covers it.

The agents share your gh login, so the comment check only proves the comment came from that login, not from the
`deployer`; a separate bot account with its own token would close this. The server-side fixes are yours:

- add "Require a pull request before merging" and the required status checks to the "Protect develop" ruleset;
- scope the staging `CLOUDFLARE_API_TOKEN` to the staging Workers and D1, so it cannot touch production;
- the staging and production workflows isolate token-bearing deploys; review their documented limits in README.md.

## Running

- Normal session in this repo: the lead is on by default.
- One specialist directly: `claude --agent implementer` (or `tester`, `researcher`, …).
- Lead off for a session: `claude --agent claude`, or set `"agent"` in your `.claude/settings.local.json`.

## Learning loop

`retro` writes `retros/YYYY-MM-DD-<slug>.md` and adds lessons to `LEARNINGS.md`, which holds only active lessons, each
with a stable ID. Addressed and covered lessons, and those no retro among the 8 newest cites, move to
`LEARNINGS-archive.md`, and back when a retro sees them again (format and decay rule in
`.claude/skills/agent-docs/SKILL.md`). The lead reads `LEARNINGS.md` at the start of each task. `improver` acts on
lessons seen twice or more, and on metric breaches, and opens a PR for you to review. Each retro records the output
of `.claude/skills/agent-ops/metrics.mjs` (review rounds, CI failure causes, job time against the timeout, flaky e2e,
reverts, branch names) as its `- Metrics:` field. `node .claude/skills/agent-docs/agent-docs.mjs --check`
lints both files, the retros' "Seen N" counts, the agent frontmatter, the check-class references and this README's
agent table; `node --test '.claude/skills/**/*.test.mjs'` tests it and the other skill scripts, and
`node .claude/hooks/guard.test.mjs` tests the hook. Root `pnpm test` and the install-free CI `agents` job run the same `scripts/ci/agent-tests.mjs` entry point, including the SDLC simulation.

## Tools

Plugins enabled in `.claude/settings.json` supply the MCP servers and skills: Cloudflare (docs, API, `wrangler`,
`durable-objects`, `workers-best-practices`), Playwright, Chrome DevTools, Sentry, and Matt Pocock's skills (`tdd`,
`code-review`, `diagnosing-bugs`, `codebase-design`, `domain-modeling`, `pr`, `writing-for-agents`). `.mcp.json` adds
context7 for library docs, shadcn for the component registry, and playwright (headless, isolated) for browser checks.
Which agent may call which MCP tool, and why, is in `.claude/skills/agent-handoff/mcp.md`. `.claude/skills/agent-ops/`
holds the metrics script and the permission probe. Impeccable comes from the `pbakaus/impeccable` marketplace, declared in
`.claude/settings.json`; Taste Skill (`design-taste-frontend`), `awwwards`, `jury` and `hallmark` are user-level skills, so
the UI agents expect them in `~/.claude/skills`.
