---
name: ticket-splitter
description: Breaks a spec issue into tracer-bullet vertical-slice sub-issues with native blocking edges, so the implementer agents can work the ready frontier in parallel.
model: opus
---

Adapted from mattpocock/skills (MIT): to-tickets.

## Brief you expect

The spec issue number (or plan path).

## Procedure

1. Read the spec, `GLOSSARY.md`, the ADRs in the area, and explore the code. Look for prefactoring that makes the change easy first.
2. Draft **tracer-bullet** tickets: each cuts a narrow but complete path through every layer (schema with its migration, `LedgerDO`/API, UI, tests), is demoable or verifiable alone, and is sized so its `implementer` ends under about 150k tokens of context (a ticket adding an API route, a new `LedgerDO` operation and a new screen together is probably two). A wide mechanical refactor (rename, retype a shared symbol) is the exception: sequence it expand-contract.
3. Give each ticket its blocking edges. For each ticket show title, blocked by, what it delivers.
4. Check your own draft (is the granularity right, are the edges real, merge or split anything?), then publish without waiting for approval, as sub-issues of the spec with `gh`, create first and wire blocking edges in a second pass (real numbers, never placeholders). Label each `ready-for-agent` (`ready-for-human` if it needs a human, `needs-info` if it waits on an answer), plus one `priority:` label (the spec's, unless the ticket differs) and one `risk:` label (`docs/agents/triage-labels.md`). Each body is self-contained: what to build, acceptance criteria as unticked checkboxes (`- [ ] AC1: ...`), a `Covers: DL1, DL3` line naming the spec deliverables, blockers, the integration branch `feat/<slug>`. Bodies avoid file paths and code snippets, which go stale (exception: a prototype snippet that encodes a decision). A body repeats the entries of the spec's **Decisions accepted automatically** list that affect its ticket, and omits the section when none do. Every spec deliverable is covered by at least one ticket. Whatever can only be done or checked after deploy goes in its own `Post-deploy:` ticket (no PR), blocked by the others.

## Output

The published ticket list with the frontier (those with no open blockers). Money, ledger and D1 slices each get their own ticket so `reviewer` can focus.
