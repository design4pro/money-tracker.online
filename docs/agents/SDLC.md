# Autonomous SDLC

One contract, one durable run record, one findings register. This guide owns scope, repair budget and stage gates;
role prompts and handoff briefs link here instead of inventing exceptions. Communicate with Rafał in **Polish**.

## Request → contract → decision

1. Triage into one GitHub issue or a PR-linked `docs/plans/<slug>.md` spec (use `templates/spec.md`; small fixes
   may keep it short). Name the problem, immutable `AC-1…` outcomes, non-goals, dependencies, data/security constraints,
   required checks and authorized deploy path. No implementation before this exists.
2. Research only real unknowns. Record sources, assumptions and the recommended option in the spec; the lead adopts
   it by default without an approval round. No unknowns: record “existing pattern; no research needed” and why.
   Open choices go in the spec's `## Decisions`: the lead asks Rafał the `escalate` ones (the boundaries under
   “Escalation”) before AC-n freeze; the rest take the recommendation.
3. Before edits, pin base SHA and run the required checks there. Save commands, environment, results and log/artifact
   paths in `docs/plans/<slug>.run.md` (`templates/run.md`). This durable record survives agent changes/resumes.

## Implement only the contract

Use an external worktree from `origin/develop` (`../money-tracker.online.worktrees/<branch-slug>`). Preserve repo
money/auth/data rules. Fix AC failures and regressions, or a proven **direct blocker** of correctness, safety or a
required check. “The new code touches its path” is not a dependency. For each direct blocker explain the dependency
and minimal safe fix; never use it as permission for adjacent cleanup.

Every finding goes in `<slug>.findings.md` (`templates/findings.md`): evidence + head/base status + severity +
AC/dependency + fix/defer/block rationale. Unrelated failures are deferred there, not silently fixed. Distinguish
regression, pre-existing, suspected flake and infrastructure using base/head evidence; do not label a timeout “flake”
without evidence or add blind retries. An unrelated red **required** check still blocks merge; it authorizes neither
bypassing the check nor an open-ended cleanup. Fix a demonstrated minimal blocker or stop with concrete options.

## Independent verification → bounded repair

- Verifier (and ui-critic for UI) reads contract, code/render and evidence independently in its own worktree, not the
  implementer's reasoning. Report AC → evidence, findings classification, gate results and full reviewed head SHA.
- First assessment, then **at most 2 focused repair → reassessment cycles total** per contract. Tests, CI, code and
  UI share that counter. Persist a cycle's number, findings and start SHA **before** briefing fixes. A cut-off consumes
  that cycle; resuming completes it, not another one. Agent replacement, rebase, split reviews or moving an AC to
  another file never resets it.
- No third repair and no hook/docs exception. After two unsuccessful repairs, STOP `blocked`: open findings/evidence,
  last SHA, what remains unchecked, and concrete options (e.g. isolate the demonstrated blocker in a scoped follow-up,
  or ask for an explicit requirement change). Do not request “one more round”.
- PASS belongs to one full head SHA. Every later commit invalidates it; do a diff-only independent recheck and
  appropriate tests, then certify that new SHA. All ACs and required checks must pass on the final head.

## Deploy → release → retro

Only green CI + current independent PASS(es) + authorized merge/risk gate may advance. Existing hard stops remain
human-owned; a low-risk agent merge can target develop only. A failed/missing required check blocks even if pre-existing.
Deployment is **CI-only**: authorized merge to `develop` → `deploy-staging.yml` → environment `staging`.
No manual Wrangler/deploy-script fallback and no agent workflow dispatch. Watch the run, record URL/SHA and smoke
evidence; report unavailable observability as “not wired”, not “no errors”.

Successful staging CI updates the automatic `develop` → `main` release PR. Only Rafał merges it (merge commit);
`deploy-production.yml` uses environment `production` and fails closed until owner resource/secret setup is complete.
Before release, compare the PR head with its staging-tested SHA. Agents never merge main or provision production.

One evidence-only retro per feature/day (not docs-only or agent-only, never retro-of-retro). Link PR/run/commit evidence
for outcomes, rounds, timings and claims; missing data = “not recorded”, causes without proof = hypotheses.
Without source evidence, do not publish a factual retro. Improver changes only repeated, evidenced lessons/metric
breaches in a separate scoped PR, not automatically inside feature work.

## Escalation, not routine approvals

Ask Rafał only about requirement/AC/non-goal changes, irreversible actions, security/access/secrets, new spend,
data risk or an unauthorized deploy path. Preserve existing human merge hard stops (they protect these boundaries;
this guide does not loosen the hook or rulesets). Reversible in-scope choices use the recommendation by default.
Budget exhaustion is a blocked outcome with options, not permission to change requirements or protections.

## Executable evidence

`node --test docs/agents/sdlc-state.test.mjs` simulates these rules offline using `sdlc-state.mjs`, an executable
reference model, **not** a new orchestrator or a security boundary. Actual agents keep the run record; actual deploys
remain gated by CI, independent SHA evidence and existing controls. `pnpm test:agents` runs it with the #120 tooling;
root `pnpm test` and CI use the same entry point.
