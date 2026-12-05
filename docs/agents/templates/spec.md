# <slug>: contract

- Request / GitHub issue: <link, or this PR-linked spec>
- Problem and desired outcome:
- Non-goals:
- Dependencies / data / security constraints:
- Authorized deploy: develop → staging CI; automatic release PR; main only by Rafał
- Required check classes / commands:

## Acceptance (freeze before implementation, once no escalate decision is open)

- AC-1: <observable outcome and how to prove it>

## Research decision

- Sources / date:
- Recommended option (adopt by default) / rationale:
- Assumptions / unknowns: <or existing pattern; no research needed, because…>
- Alternatives: <only real trade-offs>

## Decisions

Every open choice, one item each, instead of a guess. `escalate`: it crosses a boundary in SDLC.md "Escalation, not
routine approvals"; the lead asks Rafał one per message. `default`: the recommendation is adopted without asking and
goes straight to Resolved. For UI, privacy/masking and data features, add items for every non-figure tell (status
words, colours, progress bars, empty lines, layout height) with the owner's decision on each, the empty, error and
extreme states, and the seed rows and fields the feature shows (`check:fields`). An `escalate` item found after freeze
is an AC change (SDLC.md).

### Open

- D-1 <question> — class: escalate
  - Options: <A …, B … — each with its trade-off>
  - Recommendation: <option and why>

### Resolved

- D-2 <question> — class: default
  - Options: <A …, B … — each with its trade-off>
  - Recommendation: <option and why>
  - Decided: <choice> (Rafał | default, YYYY-MM-DD)

## Plan

Precedence when documents disagree: Acceptance and non-goals above > this plan > research > the request. The maker
ticks each item and marks a finished phase heading ✅ in the same commit as the work; a resumed maker starts at the
first phase without ✅.

### Phase 1: <name> (AC-n)

- Result: <what works after this phase>
- Files: <path — what changes; reuse existing functions by path>
- Tests: <happy path, empty state, error case; written first where it fits>
- Automated verification:
  - [ ] <command → expected result>
- Manual verification:
  - [ ] <what a person or reviewer looks at>

## Risks

<What can break, and how we would notice.>

Changes to AC/non-goals require Rafał's decision, recorded here; never silently rewrite them to match the result.
