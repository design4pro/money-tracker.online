# astro-generated-drift: contract

- Request / GitHub issue: Rafał, 2026-12-05 ("fix the .astro files drift too"); this PR-linked spec. Origin: F-2 in `claude-md-conditional.findings.md`.
- Problem and desired outcome: `apps/site/.astro/` (Astro-generated types/settings) is tracked in git because the root `.gitignore` still names the old `packages/landing/.astro/` path. Running typecheck/test rewrites the tracked files, leaving every worktree dirty and turning `pnpm format:check` red. Generated files should be ignored and untracked.
- Non-goals: changing Astro config, site code, oxfmt rules beyond what AC needs, or removing the stale `packages/*` ignore lines' neighbours.
- Dependencies / data / security constraints: none; no secrets, no deploy config.
- Authorized deploy: develop → staging CI; automatic release PR; main only by Rafał
- Required check classes / commands: `check:gate`.

## Acceptance (freeze before implementation)

- AC-1: `git ls-files apps/site/.astro` is empty on head and `apps/site/.astro/` is ignored (`git check-ignore`).
- AC-2: From a clean checkout of head (no `apps/site/.astro/` present), `pnpm typecheck --force` and `pnpm test --force` pass as on baseline (Astro regenerates what it needs), and afterwards `git status --porcelain` is empty and `pnpm format:check` passes.
- AC-3: CI (`check`, `e2e-site` if triggered) is green.

## Research decision

- Existing pattern; no research needed: the root `.gitignore` already ignores `.astro/` for the old package paths; Astro docs treat `.astro/` as generated (`astro sync`).

## Implementation / tests / risks

1. Baseline on base: gate + `git status` after it (expect drift). 2. Ignore `apps/site/.astro/`, `git rm --cached` it. 3. Prove AC-2 from a clean checkout. Risk: a site script that needs the types before `astro sync` — AC-2 catches it.
