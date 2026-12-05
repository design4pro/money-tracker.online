# agents-decisions-first: contract

- Request / GitHub issue: this PR-linked spec (phase 3 of the agent-workflow optimization; phase 1 was PR #132,
  phase 2 PR #133).
- Problem and desired outcome: design decisions surface in review rounds instead of before code. #115 ui-critic round 1
  had 5 findings and round 2 a parked bug on the same path (retro 2026-12-04-staging-batch-113-115); #111 hit a blocker
  because the seed never set the fields the widget shows (retro 2026-12-04-staging-batch-107-111); lesson
  `planner/masking-tells` (a privacy feature needs the owner's decision on every non-figure tell) is still prose;
  verifier median 2 rounds, max 5. Outcome: the spec lists every open decision with options, trade-offs, a
  recommendation and a class before the plan; the lead asks Rafał only the `escalate` items, one per message, before
  AC-n freeze; research answers neutral questions about current behaviour, separate from the desired change.
- Non-goals: automations, PR template, CI changes (phase 4); sandboxes (phase 5); changing the repair budget, merge
  gate or hard stops; giving subagents a channel to Rafał; rewriting old plans or retros; product code; `tools/**`;
  `.claude/settings.json` or hooks. Changed paths stay inside `.claude/agents/**`, `.claude/skills/**`, `CLAUDE.md`,
  `docs/agents/**`, plus these three `docs/plans/agents-decisions-first*` files.
- Dependencies / data / security constraints: Node built-ins only in `sdlc-state.mjs`; no secrets, never read
  `.dev.vars`/`.env*`. Prompts short, replace not append (`writing-for-agents`); comments describe current code.
- Authorized deploy: develop → staging CI; automatic release PR; main only by Rafał. Agent change: Rafał merges this PR
  (hard stop).
- Required check classes / commands: `check:gate` (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`,
  with `--force` on the final head), `check:adversarial` (the `sdlc-state.mjs` model changes), plus
  `node .claude/skills/agent-docs/agent-docs.mjs --check` and
  `node --test '.claude/skills/agent-ops/*.test.mjs' '.claude/skills/agent-docs/*.test.mjs' docs/agents/sdlc-state.test.mjs`.

## Acceptance (freeze before implementation)

Text copied verbatim from the lead's brief; the "Proof" lines sharpen how each is shown. No `escalate` decision is
open (see `## Decisions`), so these are frozen.

- AC-1 The spec template gets a `## Decisions` section before `## Plan`: each open decision as one row/item with
  options, trade-offs, a recommendation and a class (`escalate` = an SDLC.md boundary, or `default` = adopt the
  recommendation); settled ones move to "Resolved" with who decided (Rafał / default) and date. AC-n freeze only after
  no `escalate` item is open.
  - Proof: `docs/agents/templates/spec.md` diff shows `## Decisions` between `## Research decision` and `## Plan`, with
    `### Open` and `### Resolved`, the item shape (options, trade-offs, recommendation, class, decided by + date) and
    the freeze rule on the `## Acceptance` heading; this contract uses the same section (dogfood).
- AC-2 Planner prompt: lists decisions in that section instead of guessing; for UI, privacy/masking and data features it
  enumerates the non-figure tells, empty/error/extreme states, and the seed rows/fields the feature shows (absorbing
  lessons `planner/masking-tells` and the `check:fields`/seed rule), as `escalate` or `default` items. Lead prompt:
  after the planner returns, asks Rafał the `escalate` items one per message with options and the recommendation (the
  decision interview), records answers via the next brief, adopts `default` items without asking. Both prompts stay at
  or under base word counts (lead 1415, planner 404) — replace, don't append.
  - Proof: `wc -w .claude/agents/lead.md .claude/agents/planner.md` → at most 1415 and 404; `planner.md` names the
    tells list, the three state kinds and seed rows/fields; `lead.md` names one-per-message, options + recommendation,
    next brief, `default` without asking; `briefs.md` carries the answers field.
- AC-3 Researcher prompt and the `researcher` row in `.claude/skills/agent-handoff/briefs.md`: the lead briefs neutral
  questions about current behaviour plus "the decision it feeds"; the researcher reports evidence against any hypothesis
  in the brief first, uses findings as headers, separates "read" from "ran", and records the base SHA. Researcher ≤ 273
  words.
  - Proof: `wc -w .claude/agents/researcher.md` → at most 273; its output block has `BASE:`, the against-hypothesis
    line first, one header per finding, `READ:` and `RAN:`; the `briefs.md` row names neutral current-behaviour
    questions, the decision it feeds and the base SHA.
- AC-4 `planner/masking-tells` (and any other lesson the new section now enforces) moves to `LEARNINGS-archive.md` as
  ``Covered by `docs/agents/templates/spec.md`.``; agent-docs `--check` passes.
  - Proof: `grep -c masking-tells docs/agents/LEARNINGS.md` → 0; the archive line under `## planner` ends with that
    clause; `agent-docs: ok`. Other lessons reviewed in D-4.
- AC-5 `docs/agents/sdlc-state.mjs` reference model (and its test) reflects the rule "no AC freeze while an `escalate`
  decision is open", if the model has a freeze step; if not, record why it does not apply.
  - Proof: the model has a freeze step (`startRun` rejects a run without a frozen contract, `sdlc-state.mjs:9-17`);
    a new `sdlc-state.test.mjs` test, seen failing first, shows `startRun` rejects an open `escalate` decision and an
    `escalate` resolved by `default`, and accepts resolved ones (D-3).
- AC-6 Full gate, agent-docs `--check` and node tests pass at the final head; no product code, no `tools/**`, no
  `.claude/settings.json` or hooks change.
  - Proof: final gate table in the run record on the final head; `git diff --stat 4ce13cd..HEAD` lists only allowed
    paths.

## Research decision

- Sources / date (2026-12-05): humanlayer/skills `rpi` (https://github.com/humanlayer/skills,
  `plugins/rpi/skills/rpi/references/create-research-questions/process.md`, `create-research/process.md`,
  `create-design-discussion/process.md`), from the lead's brief; not re-fetched.
- Recommended option (adopted): research questions are neutral (how the system works now, with source pointers) and
  the desired change stays in a separate request; research output uses findings as headers, separates tests/files read
  from checks run, and records the repo SHA. The design discussion asks the human one decision at a time with options,
  trade-offs and a recommendation, waits for the answer and moves each settled choice to "Resolved design questions"
  before the plan.
- Adaptation to this repo: subagents cannot talk to Rafał, so the planner writes the decisions and the lead runs the
  interview. SDLC.md "Escalation, not routine approvals" limits it to `escalate` items (requirement/AC/non-goal
  changes, irreversible actions, security/access/secrets, new spend, data risk, unauthorized deploy path); every other
  item takes the recommendation by default, so there is no routine approval round.
- Assumptions: Rafał answers in the main session; while he has not, the run block says `waiting_on_rafal` (an
  existing status the ledger already lists). The model change is offline reference evidence, not a gate (SDLC.md
  "Executable evidence").
- Alternatives: the full rpi design-discussion round for every decision (rejected: SDLC.md forbids routine approval
  rounds); giving the planner a channel to Rafał (non-goal).

## Decisions

Open decisions, one item each; a settled one moves to Resolved with who decided and the date. `escalate`: an SDLC.md
boundary, the lead asks Rafał one per message; `default`: the recommendation is adopted without asking. AC-n freeze
once no `escalate` item is open.

### Open

None. No item below touches an SDLC.md boundary.

### Resolved

- D-1 Where does `## Decisions` sit in the template? — class: default
  - Options: A after `## Research decision`, before `## Plan` (decisions draw on research and feed the plan); B before
    `## Acceptance` (decisions shape AC, but the AC text usually comes frozen from the request).
  - Recommendation: A; the freeze rule goes on the `## Acceptance` heading so the order does not hide it.
  - Decided: A (default, 2026-12-05)
- D-2 Who moves `default` items to Resolved? — class: default
  - Options: A the planner writes them straight into Resolved as `default`, only `escalate` items stay Open; B all stay
    Open until the lead's next brief moves them (one more maker commit per task, no information gained).
  - Recommendation: A; every item keeps its options and trade-offs in Resolved, so Rafał can still overrule one in PR
    review, and that overrule is an `escalate` (a requirement change) handled like any other.
  - Decided: A (default, 2026-12-05)
- D-3 How does `sdlc-state.mjs` model the freeze rule? — class: default
  - Options: A a new `decisions` argument to `startRun`, kept out of the contract fingerprint: each item
    `{ id: 'D-n', class: 'escalate' | 'default', resolved?: { by: 'Rafał' | 'default', date: 'YYYY-MM-DD' } }`; start
    is refused while any item is unresolved, or an `escalate` item is resolved by anyone but Rafał; B decisions inside
    `contract` (then `assertContract` would treat any later `default` decision as an AC change and break its test).
  - Recommendation: A, default `decisions = []` so existing callers and tests keep passing; `state.decisions` stores a
    copy; `resumeRun` unchanged.
  - Decided: A (default, 2026-12-05)
- D-4 Which lessons does the new section cover (AC-4)? — class: default
  - Options: A only `planner/masking-tells`, whose content (every non-figure tell decided before building) the template
    and planner now require; B also `lead/parked-bug-on-path`, cited in the evidence.
  - Recommendation: A. `lead/parked-bug-on-path` is a review-scope rule (what a repair may fix), which a planning
    section does not enforce; it stays active. The seed rule is already archived as `planner/seed-shown-fields`
    (Addressed in `chore/agent-lessons-112`) and kept by `check:fields`. Empty `## planner` heading in
    `LEARNINGS.md` stays (the lint accepts it; the next retro adds to it).
  - Decided: A (default, 2026-12-05)
- D-5 Does `SDLC.md` change? — class: default
  - Options: A one sentence in "Request → contract → decision" step 2 naming the `## Decisions` section, the two
    classes and the interview before freeze; B leave it, prompts only (the operating contract would then not mention
    the step every role now follows).
  - Recommendation: A; the escalation boundaries themselves stay word-for-word.
  - Decided: A (default, 2026-12-05)
- D-6 Planner prompt within 404 words — class: default
  - Options: A replace the planner's `## Plan format` skeleton (which repeats and already differs from
    `templates/spec.md`: `## Goal`, `## Non-goals and research decision`, `## Acceptance` last) with "write the spec
    from the template" plus only the planner-specific notes: the Decisions enumeration, the shared-component consumer
    grep, a `## Data and money` section when schema or amounts change; B squeeze the Decisions text into the old
    skeleton (no room: the skeleton is about half the prompt).
  - Recommendation: A; it also removes a second, drifting copy of the spec format.
  - Decided: A (default, 2026-12-05)
- D-7 Researcher output shape — class: default
  - Options: A `BASE:`, `AGAINST:` (evidence against the brief's hypothesis, first), one `### <finding>` header per
    finding with its evidence, `READ:`, `RAN:`, `OPTIONS:` (real trade-offs), `RECOMMENDATION:` (for the decision it
    feeds, with the class), `UNKNOWNS:`; `ANSWER` and `ASSUMPTIONS` fold into the findings and `UNKNOWNS`; B keep the
    current block and add the new lines (over 273 words).
  - Recommendation: A; the recommendation stays because SDLC.md step 2 records one, but the findings come first and
    describe current behaviour only.
  - Decided: A (default, 2026-12-05)
- D-8 Where does the lead put Rafał's answers? — class: default
  - Options: A the shared "Every brief" line in `briefs.md` gains "Rafał's answers to `escalate` decisions not yet in
    the spec", and the maker moves the item to Resolved (Rafał, date) in its next commit; B a new planner-only field
    (misses the case where the next brief goes to the implementer).
  - Recommendation: A. The lead sets the run block `status: waiting_on_rafal` while it asks and back to `in_progress`
    after, through the same brief.
  - Decided: A (default, 2026-12-05)
- D-9 An `escalate` item found after freeze — class: default
  - Options: A it is an AC/non-goal change and follows the existing rule (ask Rafał; `assertContract` in the model); B
    a new mid-run decision mechanism (scope creep).
  - Recommendation: A; no new rule, the template sentence points at it.
  - Decided: A (default, 2026-12-05)

## Plan

Precedence when documents disagree: Acceptance and non-goals above > this plan > research > the request. The maker
(the improver) ticks each item and marks a finished phase heading ✅ in the same commit as the work; a resumed maker
starts at the first phase without ✅. Word budgets are `wc -w` at base `4ce13cd`: lead 1415, planner 404, researcher 273. Format every edited doc with `pnpm format`.

### Phase 0: contract and baseline ✅

- Result: this contract, the run record and the findings register are committed; the baseline is green on the base.
- Files: `docs/plans/agents-decisions-first{.md,.run.md,.findings.md}`.
- Automated verification:
  - [x] `pnpm install --frozen-lockfile && pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force` exit 0 on `4ce13cd`
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` ok; node tests 78/78
- Manual verification:
  - [x] AC-1..AC-6 copied verbatim from the brief

### Phase 1: model the freeze rule (AC-5) ✅

- Result: the reference model refuses to start a run while an `escalate` decision is open.
- Files:
  - `docs/agents/sdlc-state.test.mjs` first: a test named "no AC freeze while an escalate decision is open". Cases:
    open `escalate` → throws `/escalate/`; `escalate` resolved `{ by: 'default' }` → throws; unresolved `default` →
    throws; `escalate` resolved by `'Rafał'` with a date and `default` resolved by `'default'` → starts and
    `state.decisions` equals the input; adversarial forms → throw: class `'Escalate'`, `by: 'rafal'`, missing or
    malformed `date`, duplicate `id`, `id` not `D-n`, `decisions` not an array. Existing tests unchanged (no
    `decisions` argument still starts).
  - `docs/agents/sdlc-state.mjs`: `startRun({ contract, decisions = [], base, head, baseline, uiRequired })` validates
    per D-3 with one `requireThat` per rule; messages name the fix (`Ask Rafał every open escalate decision before
    freezing AC-n.`). Store `decisions: structuredClone(decisions)` in the state. Fingerprint, `resumeRun`,
    `assertContract` unchanged.
- Tests: the cases above; happy path (resolved items), empty (no argument), error (each invalid form).
- Automated verification:
  - [x] new test fails on the base model (run before the model edit), then `node --test docs/agents/sdlc-state.test.mjs` passes
  - [x] `node --test '.claude/skills/agent-ops/*.test.mjs' '.claude/skills/agent-docs/*.test.mjs' docs/agents/sdlc-state.test.mjs` all pass
- Manual verification:
  - [x] no other exported function changes signature

### Phase 2: `## Decisions` in the template and SDLC.md (AC-1) ✅

- Result: every new spec has a decisions section and the freeze rule.
- Files:
  - `docs/agents/templates/spec.md`: `## Acceptance (freeze before implementation, once no escalate decision is open)`.
    New `## Decisions` between `## Research decision` and `## Plan`, shaped like this contract's: the class legend
    (`escalate` = an SDLC.md "Escalation" boundary, the lead asks Rafał one per message; `default` = adopted without
    asking), `### Open` and `### Resolved`, one item skeleton (`- D-n <question> — class: escalate|default`, `Options:`
    with trade-offs, `Recommendation:`, `Decided: <choice> (Rafał | default, YYYY-MM-DD)`), and one line: for UI,
    privacy/masking and data features, items for every non-figure tell (status words, colours, progress bars, empty
    lines, layout height), the empty/error/extreme states, and the seed rows and fields the feature shows
    (`check:fields`). Last line: an `escalate` item found after freeze is an AC change (SDLC.md).
  - `docs/agents/SDLC.md` step 2: append one sentence: open choices go in the spec's `## Decisions`, `escalate` ones
    (the boundaries under "Escalation") are asked before AC-n freeze, the rest take the recommendation. "Escalation,
    not routine approvals" unchanged.
- Automated verification:
  - [x] `grep -n '^## ' docs/agents/templates/spec.md` → `Acceptance`, `Research decision`, `Decisions`, `Plan`, `Risks` in that order
  - [x] `pnpm format:check` ok; `node .claude/skills/agent-docs/agent-docs.mjs --check` ok
- Manual verification:
  - [x] the template names every tell in `planner/masking-tells` and the owner decision on each (so AC-4's "Covered by" is true)

### Phase 3: planner, lead and briefs (AC-2) ✅

- Result: the planner writes decisions instead of guessing; the lead interviews Rafał on `escalate` items only.
- Files:
  - `.claude/agents/planner.md` (≤ 404): per D-6, replace the `## Plan format` fenced skeleton with: write
    `<slug>.md` from `docs/agents/templates/spec.md`; list every open choice in `## Decisions` instead of guessing, with
    the class rule; for UI, privacy/masking and data features enumerate the non-figure tells, empty/error/extreme
    states and seed rows/fields (`check:fields`: the first phase sets them in the review and e2e seeds); keep the
    shared-component consumer sentence and a `## Data and money` section when schema or amounts change. Return line:
    "the plan path, a three-line summary, and the open `escalate` decisions".
  - `.claude/agents/lead.md` (≤ 1415): replace "Adopt research recommendations by default and record assumptions."
    with the interview: when the planner returns, ask Rafał its open `escalate` decisions one per message (options,
    trade-offs, recommendation), run status `waiting_on_rafal` meanwhile, pass his answers in the next brief, adopt
    `default` items and research recommendations without asking, freeze AC-n after. Pay for the added words by cutting
    duplication, e.g. the Release pipeline's parenthesis (repeated in `deployer.md`) or the "In these pipelines
    `deployer` means…" sentence (repeated under "Loops and stopping"); the improver picks the cut and keeps each rule
    in at least one place.
  - `.claude/skills/agent-handoff/briefs.md`: the "Every brief" line gains "Rafał's answers to `escalate` decisions not
    yet in the spec" (D-8).
- Automated verification:
  - [x] `wc -w .claude/agents/lead.md .claude/agents/planner.md` → ≤ 1415 and ≤ 404
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` ok (the lead's Team table is linted)
- Manual verification:
  - [x] no sentence in `planner.md` still describes `## Goal`/`## Non-goals and research decision` as the format
  - [x] every rule cut from `lead.md` still exists elsewhere (cite the path in the commit message)

### Phase 4: neutral research (AC-3) ✅

- Result: research describes how things work now, with evidence against the brief's hypothesis first.
- Files:
  - `.claude/skills/agent-handoff/briefs.md` `researcher` row: "neutral questions about how the system works now (the
    desired change stays out); the decision it feeds; the base SHA or ref to read".
  - `.claude/agents/researcher.md` (≤ 273): one line that it answers about current behaviour and reports evidence
    against any hypothesis in the brief first; the output block per D-7.
- Automated verification:
  - [x] `wc -w .claude/agents/researcher.md` → ≤ 273
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` ok
- Manual verification:
  - [x] the output block has `BASE:`, `AGAINST:` before the findings, `### <finding>` headers, `READ:` and `RAN:`

### Phase 5: archive the covered lesson (AC-4) ✅

- Result: `planner/masking-tells` is no longer a prose lesson.
- Files: move the line from `docs/agents/LEARNINGS.md` `## planner` to `docs/agents/LEARNINGS-archive.md` `## planner`,
  text and ref unchanged, ending ``Covered by `docs/agents/templates/spec.md`.`` Leave `lead/parked-bug-on-path`
  active (D-4).
- Automated verification:
  - [x] `grep -c masking-tells docs/agents/LEARNINGS.md` → 0
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` → `agent-docs: ok`

### Phase 6: final gate (AC-6) ✅

- Result: the head is green and inside scope.
- Automated verification:
  - [x] `pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force` exit 0
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` ok; node tests all pass (78 + the new test)
  - [x] `git diff --stat 4ce13cd..HEAD` → only `.claude/agents/**`, `.claude/skills/**`, `docs/agents/**`, `docs/plans/agents-decisions-first*`
  - [x] gate table with the final head SHA in the run record
- Manual verification:
  - [x] tool smoke for each changed agent (`claude --agent <name> -p "List the names of every tool you can call…"`) matches its `tools:` (frontmatter must not change)

## Risks

- Cutting words from `lead.md` drops a rule that only lived there. Noticed by: the phase-3 manual check and the
  verifier diffing the removed sentences against `deployer.md` and SDLC.md.
- Planners mark too much as `escalate`, turning the interview into the approval round SDLC.md forbids. Noticed by: the
  ledger's `waiting_on_rafal` count and retro metrics; the template ties `escalate` to the SDLC.md boundary list.
- Planners mark a real boundary as `default`, so Rafał never sees it. Mitigated by the class legend in the template:
  the planner classifies, the lead asks only `escalate` items. Noticed by: no agent checks the class; a misclassified
  boundary surfaces at review as an AC or non-goal question that only Rafał can answer.
- The researcher drops the recommendation in favour of neutrality and the lead has nothing to adopt. Noticed by: a
  research return without `RECOMMENDATION:`; D-7 keeps the field.
- The model's `decisions` validation is bypassed by an odd shape (strings, missing keys). Noticed by: the adversarial
  cases in phase 1.

Changes to AC/non-goals require Rafał's decision, recorded here; never silently rewrite them to match the result.
