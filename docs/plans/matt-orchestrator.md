# Plan: `matt` orchestrator + one subagent per Matt Pocock skill phase

## Context

The project runs `lead` as its default agent (`.claude/settings.json` → `"agent": "lead"`), with a fixed route: planner → implementer → reviewer, plus designer. The user wants an orchestrator modelled on Matt Pocock's skills (github.com/mattpocock/skills, MIT; already installed as plugin `mattpocock-skills@claude-plugins-official` 1.3.1, and the repo already has its setup: `docs/agents/{issue-tracker,triage-labels,domain}.md`, `GLOSSARY.md`, `docs/adr/`). The orchestrator decides the route from the task itself, following Matt's `ask-matt` router (main flow idea→ship, on-ramps triage/diagnose/wayfinder, phase boundaries), and every phase gets its own subagent.

Platform constraints that shape the design:

1. **Only the main thread can spawn subagents and talk to the user.** So `matt` must be the _main-thread agent_ (`"agent": "matt"`), not a subagent; it replaces `lead`.
2. **HITL phases (grilling, wayfinder, prototype review) need the user**, but subagents can't ask the user and can't be resumed. Pattern: **round-based subagents**. Each run reads state from files/issues, does the fact-finding itself, writes what it settled (GLOSSARY, ADRs, map issue), and returns _one numbered round of questions with recommended answers_ (Matt's `grilling` format). `matt` puts the round to the user (AskUserQuestion or plain text), then starts a fresh run with the answers. State lives in the repo/tracker, so fresh runs lose nothing.
3. **Most of Matt's flow skills have `disable-model-invocation: true`** (wayfinder, grill-with-docs, to-spec, to-tickets, implement, implement-spec, retro, triage, handoff, ask-matt). Neither the Skill tool nor the `skills:` preload of a subagent reliably loads them (claude-code issue #51007). So each agent body carries a condensed, repo-adapted version of its skill's procedure (credited, MIT), and only the model-invocable skills are preloaded via `skills:` (`grilling`, `domain-modeling`, `tdd`, `code-review`, `research`, `diagnosing-bugs`, `prototype`, `pr`, `codebase-design`, `writing-for-agents`, `wizard`).

## Agents (`.claude/agents/`)

| Agent                              | Skill(s)                                                            | Mode                  | Output                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `matt` (new, main thread)          | ask-matt + PHASE-BOUNDARIES                                         | —                     | routes, relays question rounds, merges green PRs into `develop`                                                                                                           |
| `wayfinder` (new)                  | wayfinder (+grilling, domain-modeling)                              | round-based HITL      | map issue `wayfinder:map` + child decision tickets; one ticket per run; returns a question round or "map clear → hand to spec-writer"                                     |
| `griller` (new)                    | grill-with-docs = grilling + domain-modeling                        | round-based HITL      | updates `GLOSSARY.md`, `docs/adr/`; returns next round or "frontier empty" + summary file `docs/plans/<slug>.grill.md`                                                    |
| `researcher` (new)                 | research                                                            | AFK, background       | cited `docs/research/<slug>.md`                                                                                                                                           |
| `prototyper` (new)                 | prototype                                                           | HITL via preview link | throwaway code on `prototype/<name>` branch, reports what to look at                                                                                                      |
| `spec-writer` (replaces `planner`) | to-spec                                                             | AFK                   | **short** mode: `docs/plans/<slug>.md` (Goal/Steps/Tests, as today); **full** mode: spec GH issue labelled `ready-for-agent`                                              |
| `ticket-splitter` (new)            | to-tickets                                                          | AFK                   | tracer-bullet sub-issues of the spec with native blocking edges                                                                                                           |
| `implementer` (update)             | implement + tdd + pr                                                | AFK                   | worktree from `origin/develop` (or the integration branch; reuses the task branch when the brief names one), red-green slices, self `code-review`, PR body shaped by `pr` |
| `bug-diagnoser` (new)              | diagnosing-bugs                                                     | AFK                   | tight red feedback loop first, fix + regression test, PR                                                                                                                  |
| `reviewer` (update)                | code-review (Standards + Spec axes) + repo money/ledger/D1/UI rules | AFK                   | `APPROVE` or must-fix list                                                                                                                                                |
| `triager` (new)                    | triage                                                              | AFK proposal          | proposed labels/agent-brief per raw issue; applies only after `matt` confirms with user                                                                                   |
| `architect` (new)                  | improve-codebase-architecture + codebase-design                     | AFK                   | ranked deepening opportunities report                                                                                                                                     |
| `retro` (new)                      | retro + writing-for-agents                                          | AFK                   | ranked environment improvements (navigation, lint/CI checks, standards, steering; no local hooks) from the session log `~/.claude/projects/<project>/<session>.jsonl`     |
| `designer` (keep)                  | —                                                                   | AFK                   | unchanged                                                                                                                                                                 |

Every agent keeps the repo rules already in `implementer.md`/`reviewer.md` (big.js TEXT money, `LedgerDO`, D1 migrations, read-only `legacy/`, branches from `origin/develop`, PRs into `develop`, never `main`). Each body stays short: role, inputs it expects in the brief, procedure, output contract.

## `matt` routing (body of `.claude/agents/matt.md`)

`tools: Agent(wayfinder, griller, researcher, prototyper, spec-writer, ticket-splitter, implementer, bug-diagnoser, reviewer, triager, architect, retro, designer), Read, Grep, Glob, Bash, WebSearch, AskUserQuestion`, `model: opus`.

Classify first, then route (first match wins):

1. **Question** → answer yourself.
2. **Raw incoming issues** ("go through the issues") → `triager`, confirm labels with the user, agent-ready ones re-enter at step 6.
3. **Bug**: obvious cause → `implementer` (failing test first). Resists a first look / flaky / regression → `bug-diagnoser`, then `retro` on that run.
4. **Huge and foggy** (greenfield, more than one session, the way isn't visible) → `wayfinder` charting run; fire `researcher` per research ticket in parallel; then loop `wayfinder` one ticket per run, relaying rounds. Map clear → step 6 (full mode).
5. **Idea with open decisions** (fits one session but questions remain) → `griller` rounds until the frontier is empty. A question needing a runnable answer → `prototyper`, then back to `griller`. Facts outside the repo → `researcher`.
6. **Decided work**, by size:
   - tiny and clear (one commit, no decisions) → `implementer` directly;
   - one session → `spec-writer` short → `implementer` with the plan path;
   - multi-session → `spec-writer` full → `ticket-splitter` → `implementer` per ready ticket in parallel worktrees (the frontier), merging ticket PRs (each reviewed) into one integration branch `feat/<slug>` that `matt` creates from `origin/develop` and finally opens as one PR into `develop`.
   - port from `legacy/moneymatter` → as above, `spec-writer` reads PARITY.md.
   - UI look and feel → `designer`.
7. **Every non-trivial PR** → `reviewer`; CI green + APPROVE → `gh pr merge` into `develop`.
8. **After a build that went sideways, or when asked** → `retro`; proposed changes go back to the user, approved ones to `implementer` as a `chore/` PR.
9. **Spare time / "what to improve"** → `architect`; a chosen opportunity enters at step 5.

Phase boundaries (from PHASE-BOUNDARIES.md): grill, spec and tickets run in subagents; what stays in `matt`'s thread is the user's answers and decisions, passed verbatim in each brief, with no `/compact` between grill, spec and tickets. Suggest `/compact` only at a boundary.

Task branch: when grilling or spec work starts, `matt` creates and pushes `<feat|fix|chore>/<slug>` from `origin/develop` and names it in every brief. `griller`, `wayfinder` and `spec-writer` commit and push their docs to it, and `implementer` adds a worktree tracking it, so docs and code ship in one PR. For multi-session builds it is the integration branch `feat/<slug>`.

Briefs name: task, task branch, plan/spec/map path or issue, and for HITL agents the user's answers verbatim. Report to the user briefly: what changed, PR link, checks, open questions.

## Auto-accept mode for question rounds

Matt's `grilling` and `wayfinder` say decisions belong to the human, so auto-accept is the default but guarded.

- **Round format** (`griller`, `wayfinder`): each question carries its recommended answer plus two tags: `door: one-way|two-way` (hard or easy to reverse, as in the `pr` skill) and `confidence: high|low`.
- **Modes**, set per task by the user's words ("auto", "accept recommendations", "ask me") and kept for the whole task; default from `.claude/settings.json` is not possible for agents, so `matt.md` states the default: **`auto`**.
  - `ask`: every round goes to the user (current behaviour).
  - `auto`: `matt` accepts recommendations itself and starts the next run at once, **except** questions that are `one-way`, `confidence: low`, or touch money amounts, the ledger/`LedgerDO`, D1 schema, auth, pricing, or contradict an ADR. Only those escalate to the user, batched into one round.
- **Paper trail**: auto-accepted decisions are written like any other (GLOSSARY, ADR, map Decisions-so-far) with the marker `(auto-accepted)`. At the end of the phase `matt` lists them in one short block so the user can overturn any before `spec-writer` runs.
- **Wayfinder**: `grilling`/`prototype` tickets are HITL by definition; in `auto` mode `matt` may resolve a `grilling` ticket from recommendations only if every question in it passes the guard; `prototype` tickets always go to the user.
- **Verification**: one auto-mode dry run where a guarded question (e.g. rounding of amounts) must escalate while the rest resolve silently with the `(auto-accepted)` marker.

## Coverage of mattpocock/skills (plugin 1.3.1)

Covered by an agent: ask-matt (matt), wayfinder, grill-with-docs + grilling + domain-modeling (griller), research, prototype, to-spec, to-tickets, implement + implement-spec (implementer + matt's frontier loop), tdd, pr, code-review, diagnosing-bugs, triage, improve-codebase-architecture + codebase-design (architect), retro + writing-for-agents.

Added to close the gaps (no new agents, behaviours of existing ones):

- **wizard** → preloaded in `implementer` and `bug-diagnoser`: when a step needs a human (Cloudflare dashboard, `wrangler secret put`, GitHub secrets, D1 one-off migration), generate the interactive script and report it to `matt` instead of stalling.
- **to-questionnaire** → `matt` route: when a blocker sits in someone else's head (accountant, bank API vendor, co-maintainer), `griller` writes the questionnaire to `docs/research/<slug>.questionnaire.md`; answers re-enter at `griller`.
- **handoff** → `matt` at phase boundaries, only for the narrow cases (other harness, other repo, a colleague, a side task found mid-phase); otherwise continue or subagent per PHASE-BOUNDARIES.
- **wait-what** → `matt` behaviour: when the user signals confusion, re-pitch the last message in plain words using GLOSSARY.md terms.
- **grill-me** → not needed: `griller` always works in the repo (grill-with-docs is strictly better there).

No local guardrails: the code lives on GitHub, so work is never blocked by local hooks. **setup-pre-commit** and **git-guardrails-claude-code** are out of scope. `retro` turns mechanical findings into a lint rule or a CI job in `.github/workflows/ci.yml`, never a pre-commit hook or a Claude Code hook. The existing deny list in `.claude/settings.json` stays as is (it guards `main` on GitHub and secrets, not local work).

Out of scope: teach, scaffold-exercises, migrate-to-shoehorn (course/test-library specific); all `in-progress/` skills (chief-of-staff, software-factory, loop-me, perfect-docs, writing-*, setup-ts-deep-modules, claude-handoff), unstable upstream; resolving-merge-conflicts was removed upstream in 1.3.0.

## Other changes

- `.claude/settings.json`: `"agent": "matt"`.
- Delete `.claude/agents/lead.md` and `.claude/agents/planner.md` (superseded by `matt`, `spec-writer`).
- `docs/agents/README.md`: rewrite the roles table and the flow diagram (main flow + on-ramps), credit mattpocock/skills (MIT).
- Labels: `gh label create` for `wayfinder:map`, `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`, `wayfinder:task` (only missing setup piece).
- `CLAUDE.md`: no change beyond the existing pointer to `docs/agents/README.md`.

Delivery: `implementer` on branch `chore/matt-orchestrator` from `origin/develop`, one PR into `develop`; `reviewer` pass (agent config is non-trivial behaviour); merge when green.

## Verification

- `pnpm format:check` (markdown) and a frontmatter check: every agent file has `name`, `description`, valid `tools`/`skills`; every name in `matt`'s `Agent(...)` list exists.
- Fresh `claude` session in the repo: confirm `matt` is the default agent and `/agents` lists all 14.
- Dry-run routing with four prompts and check the first delegation: a typo fix → `implementer`; "add CSV export of transactions" → `griller` round; "rebuild budgeting from scratch with envelopes and shared households" → `wayfinder`; "balance is off by a cent sometimes" → `bug-diagnoser`.
- Check one `griller` round end to end: it writes to `GLOSSARY.md`/ADR and returns numbered questions with recommendations; the next run picks up from the files.
