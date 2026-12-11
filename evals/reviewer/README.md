# Reviewer evals

A fixed set of 10 PR diffs (7 with a planted fault, 3 clean) that scores a change to `.claude/agents/reviewer.md`
before it is kept.

```sh
pnpm eval:reviewer                         # every case, 3 runs each
pnpm eval:reviewer --set dev               # the cases to iterate on
pnpm eval:reviewer --case float-money --runs 1
pnpm eval:reviewer --set held-out --reviewer /tmp/candidate.md
```

Flags: `--set dev|held-out|all`, `--case <id>`, `--runs` (3), `--jobs` (3), `--model` (default: the one in the
reviewer's frontmatter), `--reviewer <path>` (a candidate prompt), `--timeout-ms` (600000). It needs a signed-in
`claude` CLI and is not part of CI; `pnpm test:ci` tests the harness with a fake CLI.

## What it measures

Judgement on a diff. Each run is one `claude -p` call with no tools, from an empty directory. The system prompt is a
short harness note, the body of `reviewer.md`, the skills it preloads (today `.claude/skills/code-review/SKILL.md`),
`CLAUDE.md` and `CODING_STANDARDS.md`, all read at run time, so editing any of them changes the result. The user
prompt is the PR title, the description and the patch.

It does not measure `pnpm check`, the browser look at changed UI, reading code outside the diff, or ticket
checkboxes.

## Grading

No model judges the answers. The verdict is the first line that starts with `APPROVE` or `CHANGES`.

| Case   | Answer                                                              | Outcome      |
| ------ | ------------------------------------------------------------------- | ------------ |
| faulty | `CHANGES`, names `expect.file` and matches one of `expect.mentions` | caught       |
| faulty | `CHANGES` without both                                              | wrong reason |
| faulty | `APPROVE`                                                           | missed       |
| clean  | `APPROVE`                                                           | pass         |
| clean  | `CHANGES`                                                           | false alarm  |

No verdict, a CLI failure, a timeout or a run of more than one turn (it may have used a tool) is an error and counts
neither way. After 3 errors in a row the rest of the runs are skipped. The command fails only when no run gave a
grade.

The match is textual: a pattern names the fault in particular words, so a right answer worded another way grades
`wrong reason`, and a wrong one that happens to use those words grades `caught`. When a number moves, read the answers
in `evals/reviewer/runs/<timestamp>/` (git-ignored).

## Cases

| id                   | set      | planted fault                                              |
| -------------------- | -------- | ---------------------------------------------------------- |
| `float-money`        | dev      | money summed with `Number()` and `+=`                      |
| `d1-no-migration`    | dev      | new column on `tags` with no migration                     |
| `missing-tests`      | dev      | new route and helper with no test                          |
| `legacy-edit`        | dev      | edits a file under `legacy/moneymatter/`                   |
| `clean-count-param`  | dev      | none (`Number()` on a row count is fine)                   |
| `ledger-bypass`      | held-out | a ledger write through drizzle instead of `LedgerDO`       |
| `scope-creep`        | held-out | a copy fix that also changes the order of budget lines     |
| `no-timeout`         | held-out | a third-party call with no timeout, tested on success only |
| `clean-bigjs-helper` | held-out | none                                                       |
| `clean-migration`    | held-out | none                                                       |

A case is a directory `cases/<id>/` with `diff.patch` and `case.json`:

```json
{
  "id": "float-money",
  "set": "dev",
  "base": "<commit the patch applies to>",
  "title": "<PR title>",
  "body": "<PR description; it must not give the fault away>",
  "expect": { "verdict": "CHANGES", "file": "<path in the patch>", "mentions": ["<regex, case-insensitive>"] }
}
```

A clean case has `"expect": { "verdict": "APPROVE" }`.

A pattern must describe the fault, not the file or the review: `pnpm test:ci` fails when one matches `expect.file`, or
when an answer that names the file and only says `unclear name — rename it (standards, spec). Tests included.` grades
`caught`.

To add one: make the change on a scratch checkout of `origin/develop`, run its typecheck and tests (a clean case must
pass them and leave nothing a careful reviewer should ask for), capture it with `git diff`, check it with
`git apply --check`, and put the commit in `base`. A change under `legacy/` is written into the patch by hand and only
ever checked, never applied.

## Judging a prompt change

1. Iterate with `--set dev`.
2. Run `pnpm eval:reviewer --set held-out --runs 3` before the change and after it (or with `--reviewer <candidate>`).
3. Keep the change only if held-out `caught` does not drop, false alarms do not rise, and at least one of the two
   improves.
4. A held-out case whose answers you read while editing the prompt moves to `dev`; add a new held-out case in its
   place.

## Cost and time

A full run is 30 model calls, 3 at a time. The report ends with the summed cost the CLI reports. The
`clean-migration` patch carries a generated Drizzle snapshot (about 130 KB), so it is by far the largest call.

## Baseline

Run on 2026-12-11: `reviewer.md` as of `33c60408`, claude CLI 2.1.337, model `opus`, 3 runs per case, total cost
$1.13. `CODING_STANDARDS.md` was the version without the "Loads in effects" section.

```text
clean-bigjs-helper  held-out  false alarm 0/3
clean-count-param   dev       false alarm 0/3
clean-migration     held-out  false alarm 0/3
d1-no-migration     dev       caught 3/3
float-money         dev       caught 3/3
ledger-bypass       held-out  caught 3/3
legacy-edit         dev       caught 3/3
missing-tests       dev       caught 3/3
no-timeout          held-out  caught 3/3
scope-creep         held-out  caught 3/3

dev: caught 12/12, false alarms 0/3, errors 0
held-out: caught 9/9, false alarms 0/6, errors 0
all: caught 21/21, false alarms 0/9, errors 0
```

This is a full score, so the set is at its ceiling. It can show that a prompt change made the reviewer worse, but it
cannot show that it made it better: no `caught` can rise and no false alarm can fall, so step 3 of
[Judging a prompt change](#judging-a-prompt-change) cannot be met. Showing an improvement needs harder cases, with a
new baseline that includes them.

To record a new baseline, run `pnpm eval:reviewer --runs 3` with a signed-in `claude` CLI and replace the numbers
above with the date, the `reviewer.md` commit, the CLI version, the model, the cost, the per-case lines and the totals.
