---
slug: production-resources
branch: chore/production-resources
pr: 124
status: done
repairs: 1/2
active_cycle: none
verifier: rounds=1 verdict=PASS sha=a8ca33c8f40fffbf70aaa8a80fe9ca76fb884fb2
ui_critic: n/a
next: nothing, merged into develop
---

# production-resources: durable run

- Contract: [production-resources.md](production-resources.md), frozen 2026-12-05.
- Base SHA: 2b8e366531ca017426554d6d15180bace2dc5d03.
- Head SHA: recorded by the PR and SHA-bound independent review; no self-referential commit hash is embedded here.
- Worktree / environment: private worker sandbox ws-UkYWuJvUKR2pBdq6rrKmtN, /workspace/money-tracker.online, Node 22.23.5, pnpm 10.28.0.
- Repair cycle 1: resolved by normalizing generated Astro declarations, with no generated-file diff.
- Findings register: [production-resources.findings.md](production-resources.findings.md).

## Baseline (before edits, pinned base)

| Command / required?                                         | Environment                           | Result / known failures                                                                              | Log / artifact                                    |
| ----------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| pnpm format:check && pnpm typecheck && pnpm test / required | worker, no provider or deploy secrets | PASS; 7/7 Turbo test tasks, 0 cached; expected negative-path Worker exception logs do not fail tests | /tmp/production-resources-GE9o/logs/base-gate.log |

## Repair / review history (append, never replace)

| Cycle   | Start SHA / findings | Result / full reviewed SHA                          | AC -> evidence                                                |
| ------- | -------------------- | --------------------------------------------------- | ------------------------------------------------------------- |
| initial | base above; F-1..F-4 | implementation in progress; no independent PASS yet | baseline gate PASS; regression test added before config edits |

| 1 | initial working tree; F-7 | PASS; no source-policy change | local required format check |

Expected red/green test-driven implementation is not a repair/reassessment cycle.

## Final certification / delivery

- Local head evidence (no deploy credentials):
  - Regression contract: baseline 2/5 pass, 3 fail (local D1, missing SESSION, localhost origin); head 5/5 pass.
  - pnpm format:check; pnpm typecheck --force: PASS, 8/8 typecheck tasks, 0 cached.
  - pnpm test --force: PASS, 896 app tests across 50 files, 7/7 Turbo tasks, 0 cached; offline suite 55 pass / 1 lsof-dependent skip.
  - Production vite build, astro build and wrangler deploy --dry-run --outdir dist: PASS.
  - Actual unchanged CHECK_DEPLOY_CONFIG from deploy-production.yml with pinned Wrangler 4.170.0, fresh checkout-shaped paths and generated artifacts: API/web/site PASS.
  - Negative resolver controls: local D1, staging KV and staging hostname each rejected.
  - Logs: /tmp/production-resources-GE9o/logs; copied into the private job evidence before handoff.
  - Head checks ran before this evidence-only document update; final format check reruns after it. No product/test behavior changes follow the gate.
- Independent verifier: pending, must bind to the final full head SHA outside this self-referential document.
- UI critic: not applicable; no UI rendering change.
- Merge authorization / risk: no merge authorized; wrangler/workflow changes are human-owned hard stops.
- Staging deploy / smoke: not run by this task.
- Production deploy / smoke: not run; only Rafał may merge the later release PR to main.
- Owner confirms seven existing runtime secrets and production OAuth callbacks; no values are read or copied.
