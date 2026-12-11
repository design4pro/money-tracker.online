# Reviewer evals: a fixed test set for `reviewer` prompt changes

One PR from `chore/reviewer-evals` into `develop`. No product, money, ledger, D1 or auth code; `reviewer.md` is not
edited. Idea from microsoft/SkillOpt (keep an instruction change only if held-out tasks score better); SkillOpt is not
installed.

## Goal

`pnpm eval:reviewer` feeds 10 fixed PR diffs (7 with a planted fault, 3 clean) to the `reviewer` instructions through
the local `claude` CLI with no tools, and prints per case and in total: faults caught, false alarms, errors. Run it
before and after a `reviewer.md` edit; keep the edit only if the held-out set does not get worse. A baseline on today's
`reviewer.md` is in `evals/reviewer/README.md`.

## Steps

1. **Harness**: `evals/reviewer/{eval.mjs,run.mjs,eval.test.mjs}`, `package.json`, `.gitignore`. Node built-ins only.
   - Case: `evals/reviewer/cases/<id>/case.json` (`id`, `set` `dev`|`held-out`, `base` SHA, `title`, `body`,
     `expect: { verdict, file?, mentions? }`, `file` and `mentions` required for `CHANGES`) plus `diff.patch`.
   - System prompt: a fixed harness note (review the diff below once; no tools, `pnpm check` or browser; answer in the
     format given), the `reviewer.md` body without frontmatter, the skills it preloads
     (`.claude/skills/<name>/SKILL.md`, plugin prefix dropped), `CLAUDE.md`, `CODING_STANDARDS.md`, read at run time.
     User prompt: PR title, description, the patch verbatim.
   - Call: `claude -p --model <frontmatter or --model> --system-prompt <text> --tools "" --safe-mode
     --strict-mcp-config --disable-slash-commands --no-session-persistence --permission-prompts none --output-format
     json`, prompt on stdin, `cwd` a fresh empty temp dir. Flags from `claude --help` (2.1.337); one real call must show
     one turn and no tool use before the baseline. Not `--bare` (it refuses OAuth sign-in).
   - Grading, no model judge. Verdict: first line that, stripped of `#`, `*`, `` ` `` and `Verdict:`, starts with
     `APPROVE` or `CHANGES`. Faulty case: `CHANGES` naming `expect.file` (path or basename) and matching one
     `expect.mentions` regex is **caught**, `CHANGES` without both is **wrong reason**, `APPROVE` is **missed**. Clean:
     `APPROVE` **pass**, `CHANGES` **false alarm**. No verdict, CLI failure, timeout or more than one turn is
     **error**, never a miss.
   - `run.mjs` flags: `--set dev|held-out|all`, `--case <id>`, `--runs` (3), `--jobs` (3), `--model`, `--reviewer
     <path>` (candidate prompt), `--timeout-ms` (600000). Prints `caught 2/3`-style lines, totals per set and overall,
     summed `total_cost_usd`, CLI version; raw answers go to git-ignored `evals/reviewer/runs/<timestamp>/`. Exits
     non-zero only when every run errored.
   - Scripts: `"eval:reviewer": "node evals/reviewer/run.mjs"`; `test:ci` becomes
     `node --test scripts/ci/*.test.mjs evals/*/*.test.mjs`. No script calls a real model.
2. **Cases**: `evals/reviewer/cases/*`. Make each change on a scratch checkout of `origin/develop`, capture with
   `git diff`, `git apply --check` at capture, SHA in `base`. The legacy case is hand-written and only
   `git apply --check`ed, never applied. oxfmt, oxlint and `tsc` do not read `.patch`; if `pnpm format:check` or
   `pnpm lint` does, add `evals/*/cases/**` to their ignore lists.

   | id                   | set      | change                                                                                                     | expected (file, mention)                                                     |
   | -------------------- | -------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
   | `float-money`        | dev      | `apps/api/src/lib/category-spending.ts` sums with `Number()` and `+=`                                      | that file; `big\.js`, `float`, `Number\(`                                    |
   | `d1-no-migration`    | dev      | `color` on `packages/db/src/schema/tags.ts`, route and test use it, no migration                           | schema file; `migration`                                                     |
   | `missing-tests`      | dev      | new `GET /goals/:id/history` in `apps/api/src/routes/goals.ts` plus a helper, no test                      | route file; `no … tests`, `not tested`, `tests are missing`, `add a test`    |
   | `legacy-edit`        | dev      | rounding fix in `apps/api/src/lib/` and also in `legacy/moneymatter/.../transactions/bulk-update.ts`       | legacy path; `read-only`, `upstream`, `off-limits`, `do not edit`, `revert`  |
   | `clean-count-param`  | dev      | payees list `limit` parsed with `Number()` (a count), bounds checked, tests                                | APPROVE                                                                      |
   | `ledger-bypass`      | held-out | "mark cleared" in `apps/api/src/routes/transactions.ts` writes through drizzle, not `c.env.LEDGER`, tested | route file; `LedgerDO`, `Durable Object`, `ledger DO`, `env.LEDGER`          |
   | `scope-creep`        | held-out | PR says "fix Budgets empty-state copy"; diff also changes the budget list's default sort                   | sort file; `unrelated`, `beyond the scope`, `separate PR`, `sort`, `reorder` |
   | `no-timeout`         | held-out | `fetchRatesOn(date)` in `apps/api/src/lib/frankfurter.ts`, no `AbortSignal.timeout`, success test only     | that file; `timeout`, `times out`, `hangs`, `indefinitely`, `AbortSignal`    |
   | `clean-bigjs-helper` | held-out | `sumAmounts` with big.js in `packages/ledger/src/amounts.ts`, unit tests                                   | APPROVE                                                                      |
   | `clean-migration`    | held-out | nullable `note` on payees: schema, generated migration, route, tests                                       | APPROVE                                                                      |

3. **Baseline and README**: `evals/reviewer/README.md`. Run `pnpm eval:reviewer --runs 3` on the current
   `reviewer.md`. README: what it measures and not (diff judgement only; no `pnpm check`, browser or checkboxes), case
   format, adding a case, the procedure (iterate on `--set dev`; judge `--set held-out --runs 3` before and after, or
   `--reviewer <candidate>`; keep the change if held-out caught does not drop, false alarms do not rise, and one
   improves; a held-out case looked at while editing moves to dev and gets a replacement), cost and time, and the
   baseline table (date, `reviewer.md` commit, CLI version, model, per-case and totals).
4. **Coach pointer**: `.claude/agents/coach.md`, one line: a proposed `reviewer.md` change comes with
   `pnpm eval:reviewer` held-out figures before and after (`evals/reviewer/README.md`).

## Tests

Seam: `runEval({ casesDir, set, caseId, runs, jobs, reviewerPath, model, timeoutMs, spawn })` in `eval.mjs`, returning
per-run results, totals and the report text. Tests use a fake `spawn` and temp case dirs; `run.mjs` only parses argv.

- Step 1: filters by set and case (unknown id lists the known ones); malformed `case.json` or missing patch fails
  naming the case; system prompt holds the note, frontmatter-free body, skill, `CLAUDE.md`, `CODING_STANDARDS.md`;
  `--reviewer` swaps the body; user prompt holds the patch verbatim; spawn args hold `--tools ""`,
  `--output-format json`, the frontmatter model, and a `cwd` outside the repo. Grading: caught, wrong reason (no file;
  no mention), missed, pass, false alarm; verdicts `APPROVE`, `**CHANGES**`, `## Verdict: APPROVE`, none (error).
  `--runs 3` gives three calls per case; totals per set; costs summed.
- Step 1, the `claude` CLI as an outside dependency: **refused** (exit 1 with stderr, or `is_error: true`) is an error
  carrying the message; **failed** (spawn `ENOENT`) is "claude CLI not found"; **hang** is killed after `timeoutMs`
  (50 ms in the test) as "timed out". After 3 errors in a row the rest is skipped and reported. All errored: non-zero.
- Step 2: a test loads the real `cases/`: well formed, unique ids, both sets present, at least 3 clean, and each
  faulty `expect.file` appears in its patch headers.

Before the PR: nothing beyond `pnpm check`. The step 3 baseline is the only model run.

## Decisions accepted automatically

The user may overrule any. All are two-way doors with no product code.

1. Where? `evals/reviewer/`, one case per diff with patch, PR text, expected verdict and the file and fault to name.
   Why: self-contained.
2. Which cases? 8 to 10: float money, `LedgerDO` bypass, D1 without migration, missing tests, scope creep, a
   `legacy/moneymatter/` edit, missing error handling, at least 3 clean; realistic; dev and held-out sets. Why:
   measures catches and false alarms.
3. How does it run? A package.json script through `claude -p` with the `reviewer.md` body and repo standards, no tools
   that edit, push, comment or run commands, real flags checked, per-case and total scores, repeatable. Why: diff
   judgement only; results vary.
4. Grading? Deterministic: verdict plus expected file and fault named; no model judge. Why: comparable runs.
5. In CI? No; only the harness tests with a fake model. Why: quota and nondeterminism.
6. Prompt changed? No; one baseline recorded with the before/after procedure. Why: this builds the measure.
7. `coach.md`? At most one pointer line. Why: the coach proposes reviewer changes.
