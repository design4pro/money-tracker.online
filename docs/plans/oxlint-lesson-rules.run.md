---
slug: oxlint-lesson-rules
branch: chore/oxlint-lesson-rules
pr: 132
status: done
repairs: 0/2
active_cycle: none
verifier: rounds=1 verdict=PASS sha=75ee0f7fc4c320593f58e9ef688a5cf97e1c5708
ui_critic: n/a
next: nothing, merged into develop
---

# oxlint-lesson-rules: durable run

- Contract: `docs/plans/oxlint-lesson-rules.md` (AC-1..AC-9 frozen in the contract commit on this branch)
- Base SHA: 5b0fa2ba43f2c060dc18a17c9817234e0f5b2d9d (origin/develop)
- Head SHA: see the Implementation table below (last code commit `466b00e` before this record commit)
- Worktree / environment: `/Users/rafalwolak/dev/cloudflare/money-tracker.online.worktrees/chore-oxlint-lesson-rules`,
  branch `chore/oxlint-lesson-rules`, macOS Darwin 27.3.0 arm64, Node v26.13.0 (CI: `.nvmrc` 24.22.1), pnpm 10.28.0
- Findings register: oxlint-lesson-rules.findings.md

## Baseline (before edits, pinned base)

Run on 5b0fa2b in the worktree, default TMPDIR, logs in the planner's session scratchpad (not durable; results below).

| Command / required?                    | Environment | Result / known failures                                                                                                                                                                     | Log / artifact   |
| -------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `pnpm install --frozen-lockfile` / yes | macOS       | pass (warning: pnpm ignores the `pnpm.onlyBuiltDependencies` field; pre-existing)                                                                                                           | local scratchpad |
| `pnpm format:check` / yes              | macOS       | pass, 552 files                                                                                                                                                                             | local scratchpad |
| `pnpm typecheck --force` / yes         | macOS       | pass, 8/8 tasks, 0 cached                                                                                                                                                                   | local scratchpad |
| `pnpm test --force` / yes              | macOS       | pass: agents 58/58; turbo 7/7, 0 cached (shared 65, spike-ledger-d1 6, db 22, ledger 59, web 570, auth 14, api 160). `@mt/api` logs workerd "uncaught exception" lines while passing (F-16) | local scratchpad |
| `git status --porcelain` after gate    | macOS       | clean                                                                                                                                                                                       | local scratchpad |

Planner prototype (scratch dir, `oxlint@1.96.0`, `@oxlint/plugins@1.96.0`, on a `git archive` copy of base; not
committed, informs the plan):

| Probe                                                                                                                             | Result                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| plugins `typescript, react, vitest, oxc`, `correctness: error`, legacy ignored                                                    | 212 problems in 10 rules (AC-9 table in the plan)                                                 |
| same without ignoring `legacy/`                                                                                                   | 917 problems                                                                                      |
| planned config without `--disable-nested-config`                                                                                  | 630 problems, 620 under `legacy/` (nested `.oxlintrc.json` in `legacy/moneymatter/packages/*`)    |
| planned config with `--disable-nested-config`                                                                                     | 10 problems: 3 `no-unused-vars`, 5 `mt/money-no-float`, 2 `mt/no-error-text-parsing`; 0.31 s wall |
| `vitest/valid-expect` with `maxArgs: 2`                                                                                           | 0 problems                                                                                        |
| `oxlint.config.mts` auto-discovered; TS plugin via type stripping; `no-restricted-imports` `importNames` and override replacement | works; `.ts` config in a typeless package prints `MODULE_TYPELESS_PACKAGE_JSON`                   |
| `// oxlint-disable-next-line <rule> -- reason`; `reportUnusedDisableDirectives: 'error'`                                          | reason syntax accepted; an unused disable is an error                                             |
| `RuleTester` (`oxlint/plugins-dev`) with vitest `describe`/`it`, rule via `eslintCompatPlugin`                                    | passes                                                                                            |
| CLI on fixtures in a temp dir mirroring the repo layout (absolute symlinks), `--format=json`                                      | override paths apply; per-file rule IDs in JSON                                                   |
| `oxlint --rules`                                                                                                                  | no `no-restricted-syntax`; `no-restricted-imports` present                                        |

## Implementation (initial cycle, no repairs)

Commands run in the worktree on code head `466b00e`, Node v26.13.0, pnpm 10.28.0:

| Command                                                                         | Result                                                                                                                                                                                             |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm -F @mt/oxlint-plugin test` at `a972e1b` (tests, no rules)                 | red: 2 files fail to load `../src/index.ts` (no tests run)                                                                                                                                         |
| same at `2ef8523` (rules)                                                       | green after one test fix (the `import type` case needs `filename: 'a.ts'`)                                                                                                                         |
| `pnpm lint` with config only (step 5, before fixes)                             | exactly the 10 expected hits (3 no-unused-vars, 5 mt/money-no-float, 2 mt/no-error-text-parsing), none from `legacy/`, no `MODULE_TYPELESS_PACKAGE_JSON`                                           |
| `pnpm lint` at `466b00e`                                                        | exit 0; non-tty prints no summary line; `oxlint --disable-nested-config --format=json`: `"diagnostics": []`, 396 files, 127 rules                                                                  |
| `time pnpm lint`                                                                | 0.68 s wall                                                                                                                                                                                        |
| `pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force` | exit 0: format ok; typecheck 9/9 tasks; agents tests ok; turbo test 8/8: oxlint-plugin 3 files/44 tests, shared 65, spike 6, db 22, ledger 59, web 570, auth 14, api 160 (same counts as baseline) |
| `git status --porcelain` after gate                                             | clean (no `.astro` churn)                                                                                                                                                                          |

AC evidence: AC-1 `oxlint.config.mts`, `pnpm lint` exit 0, `tools/oxlint/test/config.test.ts` (exit 1 and rule IDs);
AC-2 `ci.yml` one added line; AC-3/AC-4 config-test legacy and SELF fixtures; AC-5/AC-6 RuleTester suites plus config
fixtures plus disables; AC-7 turbo test log shows `@mt/oxlint-plugin`; AC-8 `tools/oxlint/README.md`; AC-9 config rules
off plus 3 mechanical fixes.

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA | AC → evidence / commands |
| --------------------- | -------------------- | -------------------------- | ------------------------ |

| pre-review testing (not a repair) | head `62e8a8d` | tests added; 10 gap cases red by design (F-18, F-19) | see "Pre-review testing" below |
| pre-review gap fix, counter unchanged (0/2) | head `580d2f0`, F-18, F-19 | fixed at `f5e466a5` (no verifier has reviewed yet) | AC-5, AC-6: rules + cases; gate `pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force` all green at `f5e466a57a8914512d7c17c940bbce132839e8b0`: lint exit 0 (no new repo hits), typecheck 9/9, test 8/8 (oxlint-plugin 109 passed) |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

## Pre-review testing (tester, start head 62e8a8d, no repair)

Added in `tools/oxlint/test/`: `money-no-float.test.ts` (+5 valid, +9 invalid), `no-error-text-parsing.test.ts` (+9 valid,
+11 invalid), `config.test.ts` (+2 must-fire for SELF allowlist, +2 clean for `*.test.ts`/`*.spec.ts`, a new ignored-paths
describe for `legacy/**`, `.astro`, `routeTree.gen.ts`, `dist`, and a near-miss describe proving the ignores are not too wide),
plus `money-no-float.gaps.test.ts` and `no-error-text-parsing.gaps.test.ts` (rule gaps, red until the implementer fixes the rules).

| Command                             | Result                                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`                 | pass, 567 files                                                                                        |
| `pnpm lint`                         | exit 0; `time` 0.69 s wall (run record baseline 0.68 s)                                                |
| `pnpm typecheck --force`            | pass, 9/9 tasks, 0 cached                                                                              |
| `pnpm test --force`                 | exit 1 only from `@mt/oxlint-plugin`: 10 failed (gap files) / 83 passed; agents ok                     |
| `pnpm test --force --continue`      | shared 65, spike 6, db 22, ledger 59, web 570, auth 14, api 160: same counts as baseline; no other red |
| `git status --porcelain` after gate | only the test files above (no churn)                                                                   |

Red is a regression of nothing: the 10 failing cases are new tests for rule gaps, absent at base (F-18, F-19).

## Final certification / delivery

- Required checks and SHA:
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable): not applicable (no UI change)
- Merge authorization / risk:
- Staging CI URL + SHA / smoke:
- Automatic release PR / staging-tested head:
- If blocked: open evidence, unchecked surfaces, concrete options (no third repair)
