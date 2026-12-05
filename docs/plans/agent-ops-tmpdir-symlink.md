# agent-ops-tmpdir-symlink: contract

- Request / GitHub issue: Rafał, 2026-12-05 ("fix the macOS tmpdir test failure too"); this PR-linked spec. Origin: F-1 in `claude-md-conditional.findings.md` and `astro-generated-drift.findings.md`.
- Problem and desired outcome: on macOS `os.tmpdir()` is under `/var/folders/...`, a symlink to `/private/var/...`. `.claude/skills/agent-ops/workflow.test.mjs` builds its fixture root with `mkdtempSync(join(tmpdir(), 'production-guard-'))`, so the production guard correctly rejects the build path as "reached through a symbolic link" and two tests fail locally (`pnpm test` stops before turbo). CI on Linux is green. The tests should pass on macOS without weakening the guard.
- Non-goals: changing the production guard's symlink rejection or any other guard behaviour; other test files unless they fail the same way in `pnpm test`.
- Dependencies / data / security constraints: the guard protects production deploys; its symlink check must stay intact and still be tested.
- Authorized deploy: develop → staging CI; automatic release PR; main only by Rafał
- Required check classes / commands: `check:gate`.

## Acceptance (freeze before implementation)

- AC-1: On macOS with the default TMPDIR, `node --test .claude/skills/agent-ops/workflow.test.mjs` passes all tests, and `pnpm test --force` runs to completion (agents + turbo) green.
- AC-2: The guard's source is unchanged; the test still passes on Linux (CI `agents`/`check` green), and any test asserting symlink rejection still fails when the symlink rejection is removed (seen failing once).
- AC-3: The diff touches only test files plus `docs/plans/agent-ops-tmpdir-symlink*`.

## Research decision

- Existing pattern; no research needed: resolve the fixture root with `fs.realpathSync` after `mkdtempSync`.

## Implementation / tests / risks

1. Baseline: reproduce the 2 failures. 2. Resolve the tmp root via `realpathSync` in the test (and any shared fixture helper with the same pattern hit by `pnpm test`). 3. Prove AC-1..AC-3.
