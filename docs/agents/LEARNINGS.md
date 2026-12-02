# Learnings

Lessons from retrospectives, grouped by the agent they apply to. One line each, ending with the retro files that
reported it. `improver` acts on lessons with two or more retros.

## lead

## researcher

## planner

## porter

## implementer

## tester

- "Cannot find module" / "Failed to resolve import" for a package that is in `pnpm-lock.yaml` means a stale local
  `node_modules`, not a code bug: run `pnpm install --frozen-lockfile --force` and re-run before reporting. (setup PR #53)

## verifier

## deployer
