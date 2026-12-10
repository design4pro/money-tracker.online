# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

These labels sit alongside the repo's existing `type:`, `status:` and `priority:` labels and do not replace them.

The `flaky` label marks a test that went red, then green with no code change, locally or in CI. Record it before the re-run. First search `gh issue list -l flaky --search "<test name>"`: comment on a match, otherwise open an issue. Title: the full test id (`<file> > <describe> > <test>`, from the Vitest or Playwright output). Body or comment: the failure line, plus the run link (`gh run view <run> --log-failed`) or `local, <branch>@<sha>`. With two recorded failures it goes to `detective`.

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

## Queue labels

These order and gate the [ticket queue](ticket-queue.md).

| Label                                   | Meaning                                                                                 |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `spec`                                  | Spec issue; its sub-issues are the tickets. Never built directly from the queue         |
| `in-progress`                           | Claimed by a session that is working on it                                              |
| `priority: critical\|high\|medium\|low` | Queue order. Specs and tickets carry one; `medium` by default                           |
| `risk: high`                            | Money amounts, the ledger or `LedgerDO`, D1 schema or auth; review deeply. Tickets only |
| `risk: medium`                          | Ordinary change with tests. Tickets only                                                |
| `risk: low`                             | Isolated change, low blast radius. Tickets only                                         |
