# production-resources: findings register

| ID  | Finding / failure scenario                                                           | Evidence / base status                                         | Severity | AC / dependency         | Decision                                                                     |
| --- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------- | -------- | ----------------------- | ---------------------------------------------------------------------------- |
| F-1 | Local production D1 and empty ID allowlist block deploy                              | API config and workflow at 2b8e366                             | blocker  | AC-1                    | Fix with owner-approved D1 UUID; no remote migration in this task            |
| F-2 | Unpinned site SESSION cannot pass fail-closed config validation                      | site config and workflow at 2b8e366                            | blocker  | AC-2                    | Fix with owner-approved KV ID                                                |
| F-3 | API localhost origin fails validation; web lacks app.* route                         | API/web configs at 2b8e366                                     | blocker  | AC-3                    | Fix origins and top-level web route; preserve staging                        |
| F-4 | Old README table recommends apex BASE_URL and first-deploy auto-provisioning         | README and site comment at 2b8e366                             | major    | AC-5                    | Align with current production contract                                       |
| F-5 | Runtime secret values and provider callbacks are not verified                        | phase-1 audit found seven names on placeholder, no value reads | major    | owner security boundary | Defer to Rafał before public release; name checks in PR, never handle values |
| F-6 | Explicit workers.dev/preview policy and traces are outside approved ID-pinning scope | phase-1 plan                                                   | nit      | unrelated               | Defer; do not change security policy or widen known-key allowlists           |

| F-7 | Repeating format:check after baseline typecheck sees unformatted generated Astro declarations | initial head gate; baseline typecheck generated apps/site/.astro/*.d.ts; no tracked regression | blocker | required local format check | Normalize only these generated declarations back to committed formatting; no generated-file diff, tracked format policy or app change |

Severity never widens scope. Existing unrelated required-check failures still block merge.
