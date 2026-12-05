---
name: agent-ops
description: Measures the agent team and checks its permission rules. Use when a retro records its `- Metrics:` field, when judging whether a lesson or metric needs the improver, or after a change to `.claude/settings.json` permissions or hook matchers (`check:permissions`).
---

# Agent ops

Both scripts only read: every command goes through `execFileSync` with a fixed argument array. Tests:
`node --test '.claude/skills/agent-ops/*.test.mjs'` (no network, no API calls).

## Metrics

```sh
node .claude/skills/agent-ops/metrics.mjs --since <YYYY-MM-DD> [--until <YYYY-MM-DD>] [--format md|json] [--flaky] [--max-runs <n>]
```

Run it from a checkout with `origin/develop` fetched. It reads merged PRs (`gh pr list`), `ci.yml` runs and their jobs
(`gh run list`, `gh run view`), the gh login (`gh api user`), and reverts (`git log origin/develop`). Each run's job
timeouts come from `ci.yml` at its head commit. `--flaky` also reads the logs of green e2e jobs, one call per job.

The md output is the retro's `- Metrics:` field, ready to paste before `- Lessons:`:

| Metric                              | Source                                                          | Breach (becomes a lesson)           |
| ----------------------------------- | --------------------------------------------------------------- | ----------------------------------- |
| Review rounds per PR                | `<!-- review-rounds: verifier=<n> ui-critic=<n> last=<sha> -->` | median > 2, or any PR > 3           |
| Marker coverage                     | PRs numbered above `MARKER_AFTER_PR` (#120) without the marker  | any                                 |
| Merge-risk level and `warn`         | the gh user's latest merge-risk comment                         | none (context)                      |
| Time to merge                       | `createdAt` → `mergedAt`                                        | none (trend)                        |
| CI failures by cause                | first failed job and step of each failed run                    | the same job and step failing twice |
| Job time against `timeout-minutes`  | the slowest run of each job                                     | over two-thirds                     |
| Flaky e2e (`--flaky`)               | Playwright's `N flaky` line in green e2e logs                   | any                                 |
| Reverts, branch names off `<type>/` | `git log --grep '^Revert'`, PR titles, `headRefName`            | any                                 |

Cost per agent is not readable from GitHub; the line says `not recorded` until the user exports telemetry.

## Permission probe

```sh
node .claude/skills/agent-ops/permission-probe.mjs [--mode bypassPermissions|default] [--budget 1] [--model sonnet] [--settings <file>] [--dry-run]
```

It copies only the `permissions.deny` block of `--settings` (default `.claude/settings.json`) into a throwaway repo
under the system temp folder, with fake `.dev.vars` and `.env` files, and runs one `claude -p` there that tries each
rule once with invalid gh and Cloudflare credentials. It prints a table of expected and actual results and exits 1 on
a mismatch. It costs up to `--budget` dollars, so run it by hand, never in CI; `--dry-run` prints the samples for
free. Read it as a smoke test: the model may skip an item (`not attempted` is a mismatch), and a user hook such as
`rtk` may rewrite commands, so the output names the user's PreToolUse matchers. Home-folder reads and MCP denies are
listed as not probed.
