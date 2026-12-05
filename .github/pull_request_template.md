## What and why

<!-- One or two sentences. Link the issue: Closes #123 -->

## Branch and deploy

<!-- Feature PR: develop. Release PR: develop -> main, generated after staging deploy; only Rafał merges. -->

## Contract and evidence

<!-- Link issue/spec, frozen AC-n + non-goals, adopted research recommendation/assumptions.
Pinned base SHA + baseline commands/environment/results/logs; current head SHA + final command results.
Run + findings register paths; regressions/direct blockers fixed; unrelated findings deferred with evidence/severity.
Repairs started 0..2 (shared across code/UI/tests/CI, persisted across resumes); exhausted = blocked + options.
Independent verifier and UI critic (if applicable): PASS SHA + AC-to-evidence; new commit invalidates PASS.
Staging CI URL/SHA + smoke evidence (or not run); auto release PR; no manual fallback or agent main merge.
Keep #120 Review history and review-rounds marker; record real rounds, never invent a PASS. -->

## Checklist

### Tests

- [ ] Tests added or updated (e2e for new backend endpoints: happy path, empty state, error case)
- [ ] No logic change, no tests needed

### UI

- [ ] Screenshots or a short recording attached
- [ ] No UI change

### Strings

- [ ] New strings added to `en` only (other languages come from Crowdin)
- [ ] No user-facing strings

### Database

- [ ] Migration included
- [ ] No schema change

## AI assistance

<!-- None / light / heavy, and which tool. You understand and have run every line in this PR (see CONTRIBUTING.md). -->

<!-- First PR? The CLA bot will ask you to sign once with a single comment. -->
