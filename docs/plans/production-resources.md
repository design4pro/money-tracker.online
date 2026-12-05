# production-resources: contract

- Request / GitHub issue: this PR-linked spec; owner-approved production D1/KV provisioning, 2026-12-05.
- Problem and desired outcome: production is deliberately blocked by local/unpinned resources and has no web custom domain.
- Non-goals: no deployment, merge, secrets/settings changes, Cloudflare provisioning, data import, legacy cleanup, new services or security-policy changes.
- Dependencies / data / security constraints: use only the approved IDs below; preserve every staging binding and never read secret values.
- Authorized deploy: develop -> staging CI; automatic release PR; main only by Rafał.
- Required checks: targeted offline contract test; format:check, typecheck, test; production web/site builds and API dry-run; PR check/agents/e2e/source-branch; independent verification.

## Acceptance (frozen before implementation)

- AC-1: top-level API DB is money-tracker / 85abc119-3413-48ba-99b7-3b30ef984cbd and the production D1 allowlist contains exactly that ID.
- AC-2: top-level site SESSION is 79ec6b991f3845a7b4743a4adc763dfd and the production KV allowlist contains exactly that ID.
- AC-3: production BASE_URL and TRUSTED_ORIGINS equal https://app.money-tracker.online; web serves app.money-tracker.online, site serves the apex; web still binds to money-tracker-api.
- AC-4: staging resources, vars, routes and names remain unchanged; package test configs remain local; no new resource kinds, worker names, secrets or deploy paths.
- AC-5: README no longer recommends apex BASE_URL or production auto-provisioning; the PR names the seven owner-managed API secrets and app.* callbacks without their values.
- AC-6: local checks/build evidence and independent review are recorded; open the PR to develop, wait for CI, do not merge.

## Research decision

- Sources / date: phase-1 read-only audit (2026-12-05), apps/*/wrangler.jsonc, deploy-production.yml, README, and owner-provided provisioning results.
- Recommendation adopted: pin the two approved resources, reuse money-tracker-api, and keep the existing CI-only deployment path.
- Assumptions / unknowns: the owner verifies runtime secret values/provider callbacks; billing and live production behavior are not verified here.
- Alternatives: no new R2/KV/Queues/EmDash resources; the current runtime has no such bindings.

## Implementation / tests / risks

1. Add a failing offline contract test for approved IDs, public origins/routes and staging isolation (AC-1..4).
2. Update only top-level production configs, reviewed ID allowlists and stale README/comments (AC-1..5).
3. Run the shared gate and credential-free builds; inspect generated config targets and preserve fail-closed allowlists (AC-6).
4. Obtain independent review and PR CI evidence. Config/workflow edits are human-owned merge hard stops; no agent merge.

Changing the IDs, acceptance, non-goals or deployment authority requires an owner decision.
