---
name: agent-docs
description: Upkeep of the agent team's own docs. Use when editing docs/agents/LEARNINGS.md or its archive (line format, decay rule), or when listing stale worktrees and dev servers.
---

# Agent docs

## Lessons

`docs/agents/LEARNINGS.md` holds the active lessons; `docs/agents/LEARNINGS-archive.md` the rest. Both group lessons
under `## <agent>` headings (an agent file name, or `all`), one line per lesson:

```
- `<agent>/<kebab-slug>` <one instruction, no fix history> (<ref>, <ref>)
```

- The ID is stable: it never changes when the line moves between the files. Its agent part matches the heading, or
  is `all`.
- Each ref is a retro file name without `.md` (`2026-12-04-staging-batch-113-115`), or `pre-retro: <source>` for
  older sources.
- An archive line ends with one status clause: `Addressed in #<n>.`, ``Addressed in `<branch>`.``,
  ``Covered by `<path>[:<line>]`.``, ``Covered by `check:<id>`.`` or `Stale after <retro>.`. An active line has none.
- A retro that sees an archived lesson again moves it back to active, drops its status and adds its own ref.

## Decay rule

An active lesson that no retro among the 8 most recent cites moves to the archive, ending
`Stale after <the newest retro it cites>.` Retros are ordered by the date in the file name, then by the time of the
commit that added the file; an uncommitted retro is the newest. The retro agent applies the rule after adding its
lessons.

## Stale worktrees and servers

```sh
node .claude/skills/agent-docs/worktrees.mjs [--gh]
```

It lists every worktree except the main checkout and the one you run it from: branch or `detached`, `merged` into
`origin/staging` or not (`--gh` adds the PR state), uncommitted paths, `locked`, the `review-env` owner role, and the
last commit date. Then the servers listening on 5180-5229 with their working directories. Last, the commands that
would clean up: `git worktree remove` and `git branch -d` for merged, clean, unlocked worktrees, `review-env down`
for review worktrees, `kill` for servers running from a removable worktree, and `keep — <reason>` for the rest. It runs
none of them and changes nothing; the user runs what they choose. Test: `node --test .claude/skills/agent-docs/`.
