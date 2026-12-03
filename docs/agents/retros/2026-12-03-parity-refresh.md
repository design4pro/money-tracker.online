# Refresh PARITY.md and add the MoneyMatter gap roadmap (PR #67)

- Outcome: merged (docs only; commits 44fcc47, 09af293, e99912d)
- Rounds: verifier 2 (both FAIL; the owner approved fixing the round 2 findings and opening the PR without a third
  round), CI 1 (green on the first run)
- Went well:
  - The porter and researcher audit caught that `docs/cloudflare-port/PARITY.md` was stale (header "after PR #14",
    staging at #62) before anyone planned from it.
  - The implementer checked each audited row against code on `origin/staging` and caught the one row where the audit
    was wrong (default/system category).
  - The verifier checked both documents against each other and against the code, not only the diff, and found real
    contradictions, including a pre-existing one (backup row vs restore row).
- Went wrong:
  - Round 1: summary priorities were not recomputed after detail rows changed (Kategorie stayed P0, Cele/Budzety P1).
    Cause: the brief listed rows to change but not the invariant "a section's summary priority is the highest priority
    of its open rows".
  - Round 1: "Historia salda" was marked "Zrobione w API" with no endpoint. Cause: the status came from the audit list,
    not from code; "Zrobione" in the legend requires API, web and tests.
  - Rounds 1 and 2: the same priority disagreed between PARITY.md and the roadmap (passkeys P2 vs P1, AI categorization
    P2 vs P3), and OAuth was missing from roadmap P1. Cause: two documents (Polish PARITY.md, English roadmap) both
    state priorities, and nobody was told they must agree or which one is the source.
  - Round 2: the implementer introduced a status not in the legend ("Zrobione w kodzie"), and the "Tagi..." summary
    row said Zrobione while it had open rows. Cause: no stated rule that statuses come only from the legend; the round 1
    fix was applied row by row without rechecking the whole file.
  - Round 2: a non-ASCII character in a file written in ASCII-only Polish. Cause: the convention is implicit.
- Lessons:
  - lead: when briefing an edit to a status/priority doc, state its invariants in the brief (statuses only from the
    legend, summary priority = highest open priority in the section, PARITY.md and the roadmap agree), not only the rows
    to change.
  - planner: when a plan adds a second doc that repeats data from another (priorities in the roadmap and PARITY.md),
    name one as the source and have the other link to it, or list the fields that must match.
  - implementer: after editing PARITY.md or the roadmap, re-check the whole file, not only the changed rows: every
    status is a legend term, every summary row matches its detail rows, priorities match between the two docs, ASCII
    only.
  - verifier: for doc-only changes, run the full invariant checklist (legend terms, summary vs detail, cross-doc
    agreement, claims backed by code) in round 1, so round 2 does not surface new classes of finding.
