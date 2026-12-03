# Learnings

Lessons from retrospectives, grouped by the agent they apply to. One line each, ending with the retro files that
reported it. `improver` acts on lessons with two or more retros.

## lead

- Briefs for status/priority doc edits state the doc's invariants (statuses only from the legend, summary priority = highest open row, PARITY.md and roadmap agree), not only the rows to change. (2026-12-03-parity-refresh)

## researcher

## planner

- A new doc that repeats another's data (roadmap vs PARITY.md priorities) names one as the source, or lists the fields that must match. (2026-12-03-parity-refresh)

## porter

## implementer

- After editing PARITY.md or the roadmap, re-check the whole file: statuses only from the legend, summary rows match detail rows, priorities match across both docs, ASCII only. (2026-12-03-parity-refresh)

- `pnpm typecheck` regenerates `apps/site/.astro/*`, which then fails `format:check`; run `pnpm format` before the gate, never commit unrelated `.astro` churn. (design pass, 2026-12-02)

## designer

- Run the app on its own port (`pnpm -F @mt/web dev --port 518x --strictPort`) and add that origin to the local `apps/api/.dev.vars` `TRUSTED_ORIGINS`; 5173 is often another session's. (design pass, 2026-12-02)

## tester

- When 5173 is taken, run e2e with `E2E_PORT=<port> pnpm -F @mt/web e2e` (port in `TRUSTED_ORIGINS`); `reuseExistingServer` would otherwise test another session's code. `auth.spec.ts` "without email or OAuth secrets" fails whenever the local `.dev.vars` has those secrets. (design pass, 2026-12-02)

- "Cannot find module" / "Failed to resolve import" for a package that is in `pnpm-lock.yaml` means a stale local
  `node_modules`, not a code bug: run `pnpm install --frozen-lockfile --force` and re-run before reporting. (setup PR #53)

## verifier

- For doc-only changes, run the full invariant checklist (legend terms, summary vs detail, cross-doc agreement, claims backed by code) in round 1. (2026-12-03-parity-refresh)

## ui-critic

- Sign up through the UI on a port listed in `TRUSTED_ORIGINS` instead of forging the origin; there are no exchange rates in local D1, so remove any test rates you insert. (design pass, 2026-12-02)

## deployer
