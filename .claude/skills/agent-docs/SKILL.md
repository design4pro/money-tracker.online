---
name: agent-docs
description: Upkeep of the agent team's own docs. Use when editing agent prompts, docs/agents/LEARNINGS.md or its archive (line format, decay rule, lint), or when listing stale worktrees and dev servers.
---

# Agent docs

Operating policy: `docs/agents/SDLC.md`. Retro claims require linked evidence; missing data is “not recorded”, unproven causes are hypotheses. Keep run/finding templates short and avoid retro-of-retro.

## Lessons

`docs/agents/LEARNINGS.md` holds the active lessons; `docs/agents/LEARNINGS-archive.md` the rest. Both group lessons
under `## <agent>` headings (an agent file name, or `all`), one line per lesson:

```
- `<agent>/<kebab-slug>` <one instruction, no fix history> (<ref>, <ref>) [enforce: <mechanism>]
```

- The ID is stable: it never changes when the line moves between the files. Its agent part matches the heading, or
  is `all`.
- Each ref is a retro file name without `.md` (`2026-12-04-staging-batch-113-115`), or `pre-retro: <source>` for
  older sources.
- An archive line ends with one status clause: `Addressed in #<n>.`, ``Addressed in `<branch>`.``,
  ``Covered by `<path>[:<line>]`.``, ``Covered by `check:<id>`.`` or `Stale after <retro>.`. An active line has none.
- An active line may end with one `[enforce: lint]`, `test`, `hook` or `check` tag: the mechanism the improver builds
  so the lesson is never said a third time (a lint rule it proposes to the lead, since `tools/oxlint/**` is outside its
  paths). `[enforce: prose — <reason>]` keeps it a prompt line and says why no check fits. A line citing two or more
  refs needs a tag; an archive line has none (its status clause replaces it).
- A retro that sees an archived lesson again moves it back to active, drops its status and adds its own ref.

## Decay rule

An active lesson that no retro among the 8 most recent cites moves to the archive, ending
`Stale after <the newest retro it cites>.` Retros are ordered by the date in the file name, then by the time of the
commit that added the file; an uncommitted retro is the newest. The retro agent applies the rule after adding its
lessons.

## Lint and the README table

```sh
node .claude/skills/agent-docs/agent-docs.mjs --check | --write | --stale [N]
```

- `--check` exits 1 with one line per problem:
  - Agent frontmatter: keys outside `name`, `description`, `model`, `tools`, `disallowedTools`, `skills`; forms other
    than one-line scalars and `[a, b]` lists; an unquoted scalar containing `:`, `#` or a tab (quote it); a `skills:`
    name without `.claude/skills/<name>/SKILL.md`.
  - Team: the lead's `Agent(...)` list, its Team table and `.claude/agents/` naming different agents; the README agent
    table out of date, or a `.mcp.json` server missing from README Tools.
  - `.mcp.json`: a `command` server whose package is not pinned to an exact version (`name@x.y.z`), or that runs
    through anything other than `npx`, `bunx`, `uvx` or `pnpm`/`yarn dlx`.
  - MCP: an agent without a `tools:` allowlist; a granted `mcp__*` tool that `.claude/skills/agent-handoff/mcp.md`
    (`## T0`, `## T1`, `## T2` sections of backticked names) does not list as T0 or T1; a `mcp__<server>__*` grant
    for a server with any listed tool outside T0.
  - Refs: an undefined `check:<id>`, a missing `.claude/skills/...` path, a ``Covered by `<path>:<line>` `` whose line
    is blank or past the end.
  - LEARNINGS lines off the format above, including the tag: a value outside the five, upper case, a second tag or
    one before the end, `prose` without a reason, a reason on any other value, a tag on an archive line, and an
    active line with two or more refs and no tag.
  - Retros: a "Seen N times" that differs from the retros its lesson's line cites up to that retro. Every retro except
    the 12 written before lesson IDs (listed in the script) has exactly one `- Lessons:` (or `- Lessons: none`) line,
    and it is the last field: no top-level `- ` line or heading follows it. `- Lessons:` needs at least one indented
    ` -` lesson under it, each starting with its ID. A retro that cites a PR numbered above `METRICS_AFTER_PR` (#120,
    the first PR after the field was added) also has exactly one `- Metrics: …` line, the output of
    `.claude/skills/agent-ops/metrics.mjs`, before `- Lessons:`.
- `--write` regenerates the README table from the frontmatter and the lead's Team table.
- `--stale [N]` lists the decay candidates (default 8; `0` counts no retro as recent) and changes nothing.

A new frontmatter key or form is an error until it is added to the allowlist in the script, after checking the
Claude Code docs. The lint covers the docs; whether Claude Code resolves each agent's frontmatter (tool names, MCP
tools, preloaded skills) is checked only by the tool smoke: `claude --agent <name> -p "List the names of every tool
you can call, one per line. Do nothing else."` for each changed agent, compared with its `tools:`. Known limits: a
typo in a built-in tool name (`Reed`) passes the lint, and agents in subdirectories of `.claude/agents/` are not read.

## Stale worktrees and servers

```sh
node .claude/skills/agent-docs/worktrees.mjs [--gh]
```

Needs git 2.36 or later. It labels sibling vs legacy locations under `../money-tracker.online.worktrees/` and lists every worktree except the main checkout and the one you run it from: branch or
`detached`; `merged`, `fresh` or `open` against `origin/develop` (`--gh` adds the PR state); uncommitted paths;
`locked`; the `review-env` owner role; the last commit date. `merged` needs evidence beyond ancestry: a merge commit
brought the branch tip into the base, or (`--gh`) its PR merged at that tip. A tip on the base's first-parent line is
`fresh`, a branch cut from the base with no commits of its own, and is kept even after the base moves on. Then the
servers listening on 5180-5229 with their working directories. Last, the commands that would clean up:
`git worktree remove` and `git branch -d` for merged, clean, unlocked worktrees without an open PR, `review-env down`
for review worktrees, `kill` for servers running from a removable worktree, and `keep — <reason>` for the rest. It
runs none of them and changes nothing; the user runs what they choose.

Tests for both scripts: `node --test '.claude/skills/agent-docs/*.test.mjs'`.
