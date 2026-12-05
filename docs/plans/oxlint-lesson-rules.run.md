# oxlint-lesson-rules: durable run

- Contract: `docs/plans/oxlint-lesson-rules.md` (AC-1..AC-9 frozen in the contract commit on this branch)
- Base SHA: 5b0fa2ba43f2c060dc18a17c9817234e0f5b2d9d (origin/develop)
- Head SHA: 5b0fa2ba43f2c060dc18a17c9817234e0f5b2d9d (no code commits yet; the contract commit follows)
- Worktree / environment: `/Users/rafalwolak/dev/cloudflare/money-tracker.online.worktrees/chore-oxlint-lesson-rules`,
  branch `chore/oxlint-lesson-rules`, macOS Darwin 27.3.0 arm64, Node v26.13.0 (CI: `.nvmrc` 24.22.1), pnpm 10.28.0
- Stage: baseline
- Repairs started: 0/2 (shared across code/UI/tests/CI; never reset on resume)
- Active repair: none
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

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA | AC → evidence / commands |
| --------------------- | -------------------- | -------------------------- | ------------------------ |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

## Final certification / delivery

- Required checks and SHA:
- Independent verifier PASS SHA / evidence:
- UI critic PASS SHA / evidence (or not applicable): not applicable (no UI change)
- Merge authorization / risk:
- Staging CI URL + SHA / smoke:
- Automatic release PR / staging-tested head:
- If blocked: open evidence, unchecked surfaces, concrete options (no third repair)
