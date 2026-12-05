---
slug: astro-generated-drift
branch: fix/astro-generated-drift
pr: 130
status: done
repairs: 0/2
active_cycle: none
verifier: rounds=1 verdict=PASS sha=de11568b6336c0f72e736b70b4e87318c9cfb849
ui_critic: n/a
next: nothing, merged into develop
---

# astro-generated-drift: durable run

- Contract: `docs/plans/astro-generated-drift.md` (AC-1..AC-3 frozen at 94dfc9b)
- Base SHA: 662d6e7cfda11281b812b3c7476b9fa5b1e2282c (origin/develop); contract commit 94dfc9b
- Head SHA: 1aed845132981a90dfa00df1e2db6a20c692a568 (fix); run/findings commit follows
- Worktree / environment: `/Users/rafalwolak/dev/cloudflare/money-tracker.online.worktrees/fix-astro-generated-drift`, branch `fix/astro-generated-drift`, macOS (darwin)
- Findings register: astro-generated-drift.findings.md

## Baseline (before edits, pinned base)

Run on 94dfc9b (base plus contract doc only).

| Command / required?                     | Environment                        | Result / known failures                                                                                                | Log / artifact   |
| --------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `pnpm install --frozen-lockfile` / yes  | macOS                              | pass                                                                                                                   | local scratchpad |
| `pnpm format:check` (before gate) / yes | macOS                              | pass                                                                                                                   | local scratchpad |
| `pnpm typecheck --force` / yes          | macOS                              | pass, 8/8 tasks; `@mt/site` astro check 0 errors                                                                       | local scratchpad |
| `pnpm test --force` / yes               | macOS, default TMPDIR              | fail: `test:agents` 54/56, 2 fails in `.claude/skills/agent-ops/workflow.test.mjs` (F-1); `turbo run test` not reached | local scratchpad |
| `pnpm test --force` / yes               | macOS, TMPDIR under `/private/tmp` | pass: agents 56/56; turbo 7/7 (shared 65, spike-ledger-d1 6, db 22, ledger 59, web 570, auth 14, api 160)              | local scratchpad |
| `git status --porcelain` after gate     | macOS                              | dirty: ` M apps/site/.astro/content.d.ts`, `.../cloudflare.d.ts`, `types.d.ts` (F-2, the contract problem)             | local scratchpad |
| `pnpm format:check` (after gate) / yes  | macOS                              | fail: 3 files in `apps/site/.astro/` (F-2)                                                                             | local scratchpad |

## Repair / review history (append, never replace)

| Cycle (initial, 1, 2) | Start SHA / findings | Result / full reviewed SHA                                    | AC → evidence / commands                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | -------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| initial               | 94dfc9b / F-2        | implemented at 1aed845; self-check, no independent review yet | AC-1: `git ls-files apps/site/.astro` empty; `git check-ignore -v` → `.gitignore:173:apps/site/.astro/`. AC-2: `rm -rf apps/site/.astro`, then `pnpm typecheck --force` pass 8/8 (astro check regenerates `.astro/`, 0 errors); `pnpm test --force` same as baseline (default TMPDIR: only F-1 fails; real TMPDIR: 56/56 + 7/7 tasks, identical counts); `git status --porcelain` empty after commit; `pnpm format:check` pass. Extra: `rm -rf apps/site/.astro`, `E2E_PORT=5220 pnpm -F @mt/site e2e` 5/5 pass. AC-3: pending CI after push by deployer |

Record the repair number before briefing fixes. On resume continue the active cycle.
PASS stale after any new commit; record diff-only recheck + appropriate tests on that new head.

Dependency check (step 2): nothing else relies on committed `.astro/` files. `apps/site/tsconfig.json` includes `.astro/types.d.ts` (standard Astro setup; `astro check`, `astro dev` and `astro build` run sync and create it). CI and deploy workflows run `astro build` / `astro check` / `playwright` (astro dev), all of which sync. `.oxfmtrc.json` needs no ignore since the files are no longer tracked and are git-ignored (oxfmt honours `.gitignore`; `format:check` passed with regenerated files present). No `.github/` change.

## Final certification / delivery

- Required checks and SHA: local gate on 1aed845 (see cycle initial); CI pending
- Independent verifier PASS SHA / evidence: pending
- UI critic PASS SHA / evidence (or not applicable): not applicable (no UI change)
- Merge authorization / risk: pending
- Staging CI URL + SHA / smoke: pending
- Automatic release PR / staging-tested head: pending
- If blocked: n/a
