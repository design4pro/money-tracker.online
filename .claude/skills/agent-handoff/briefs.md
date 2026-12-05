# Brief fields

The lead fills every brief from this file. A specialist returns `STATUS: blocked — missing <field>` when a field its
row needs is missing (`SKILL.md`).

Every brief links the frozen issue/spec, durable run and findings register; includes full base/head SHA, baseline evidence, repairs started (0..2), active cycle (continue it after resume) and Rafał's answers to `escalate` decisions not yet in the spec (the maker moves each to Resolved as `Rafał, <date>` in its next commit). Reviewers get contract/evidence, not maker reasoning. Policy: `docs/agents/SDLC.md`.

Every brief also has: the goal in one sentence, the constraints from `docs/agents/LEARNINGS.md` or the user that
apply, and the return format.

| Role          | Required fields                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `researcher`  | question; the decision it feeds                                                                                                                                               |
| `planner`     | task; slug; branch and absolute worktree path; research or porter output                                                                                                      |
| `porter`      | feature; its PARITY rows                                                                                                                                                      |
| `designer`    | mode (shape, build or polish); plan path; branch and worktree; port; the `check:` classes the ui-critic will run                                                              |
| `implementer` | plan path; branch and worktree, created by the lead from `origin/develop`; the `check:` classes the reviewers will run; peers running in parallel and their files             |
| `tester`      | plan path; branch and worktree; port                                                                                                                                          |
| `verifier`    | plan path; branch; its own worktree `../money-tracker.online.worktrees/<branch-slug>-verifier-<tag>`; port; `check:` classes (round 1); last reviewed SHA (round 2 and later) |
| `ui-critic`   | as verifier, plus scope (change or full)                                                                                                                                      |
| `deployer`    | branch or PR; merge yes/no; the head SHA each reviewer passed; the merger (deployer or user); review-history lines (round, reviewer, verdict, SHA); UI screenshot paths       |
| `retro`       | PR list; per PR, the review history and the lead's notes; the previous retro file                                                                                             |
| `improver`    | lesson IDs or plan path; branch and worktree                                                                                                                                  |

## Rules

- Tool steps name the skill and its step, copied from the tool's current `SKILL.md`, never a paraphrased command:
  `review-env up` creates the reviewer's worktree and refuses one it did not create, so a brief never adds
  `git worktree add` first. Makers' worktrees the lead creates with `git worktree add -b <branch> ../money-tracker.online.worktrees/<branch-slug> origin/develop`;
  `WorktreeCreate` also routes `claude --worktree` and subagent isolation there from `origin/develop`.
- Every reviewer gets its own worktree path, `../money-tracker.online.worktrees/<branch-slug>-<role>-<tag>`, and its own port. Ports come from
  `.claude/skills/dev-port/SKILL.md`, one range per role, so `verifier` and `ui-critic` can run side by side; two
  agents with the same role running at once get one port each.
- The makers' briefs list the same `check:` classes as the reviewers' first brief (`checks.md`), so the makers run
  them first.
