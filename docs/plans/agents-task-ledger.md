# agents-task-ledger: contract

- Request / GitHub issue: this PR-linked spec (phase 2 of the agent-workflow optimization; phase 1 was PR #132).
- Problem and desired outcome: task state is spread over `<slug>.run.md` prose, findings, the PR body and the agents'
  memory. On 2026-12-05 the PR-body `review-rounds` marker was missing on 5/5 PRs after #120, all 5 existing run records
  on `develop` still say `Stage: verify` with PASS `pending` although their PRs merged (#124, #129, #130, #131, #132),
  and lessons marked addressed in prose came back in later retros (layout shift ×3, extreme content, parser
  mirroring ×5). Outcome: the plan carries progress (phases with ticked checks), the run record carries status in a
  machine-readable block that a read-only script lists and `metrics.mjs` reads, and a lesson seen twice must name the
  machine check that will enforce it. Phase-1 leftovers: `pnpm lint` in every spelled-out gate, and the lessons the
  new oxlint rules enforce moved to the archive.
- Non-goals: automations, cron, webhooks and the PR template (phase 4); decision interview and research neutrality
  (phase 3); changing the repair budget, merge gate, hard stops or guard hook behaviour; removing the PR-body marker
  (it stays as the fallback); rewriting old retros; product code; `.claude/settings.json`; any path outside the
  improver scope (`.claude/agents/**`, `.claude/hooks/**`, `.claude/skills/**`, `CLAUDE.md`, `docs/agents/**`) plus
  the `docs/plans/*.run.md` backfill this contract names (AC-3).
- Dependencies / data / security constraints: Node built-ins only in the scripts (no YAML package); every command the
  scripts run goes through `execFileSync` with a fixed argument array; the scripts only read. No secrets, no
  `.dev.vars`/`.env*`.
- Authorized deploy: develop → staging CI; automatic release PR; main only by Rafał. This is an Agent change: Rafał
  merges the PR (hard stop).
- Required check classes / commands: `check:gate` (with `pnpm lint`, as AC-5 defines it), `check:adversarial`
  (parsers in `ledger.mjs`, `metrics.mjs`, `agent-docs.mjs`); `check:permissions` only if hooks or settings change
  (they must not). Plus `node .claude/skills/agent-docs/agent-docs.mjs --check`,
  `node --test '.claude/skills/agent-ops/*.test.mjs' '.claude/skills/agent-docs/*.test.mjs' docs/agents/sdlc-state.test.mjs`.

## Acceptance (freeze before implementation)

Text copied verbatim from the lead's brief; the "Proof" lines sharpen how each is shown.

- AC-1: `templates/spec.md` plan section uses ordered phases, each with result, files, `Automated verification` and
  `Manual verification` checkbox lists; states the precedence rule (spec AC/non-goals > plan > research > request) and
  that the maker ticks items and marks a finished phase heading ✅ in the same commit as the work. Planner and
  implementer prompts say this in one or two lines each, replacing (not adding to) any conflicting text; the
  implementer resumes at the first phase not marked ✅.
  - Proof: the template diff; `wc -w` of `planner.md` and `implementer.md` at or below base (426 and 487); the
    planner's old `## Changes`/`## Steps`/`## Tests` skeleton is gone; this plan's phases are ticked commit by commit
    (`git log -p docs/plans/agents-task-ledger.md`).
- AC-2: `templates/run.md` starts with a machine-readable block (YAML frontmatter or a fixed key list) holding: slug,
  branch, PR number (or none), status (`todo | in_progress | in_review | blocked | waiting_on_rafal | done | canceled`),
  repairs `n/2`, active cycle, last reviewed head SHA per reviewer and verdict. Only the lead edits status;
  makers/reviewers append history rows. Lead prompt states it in one line.
  - Proof: the template diff; `parseRunRecord` accepts the template filled with real values (test); one line in
    `lead.md`, `wc -w lead.md` at or below base (1415).
- AC-3: A read-only script (e.g. `.claude/skills/agent-ops/ledger.mjs`, tested with `node --test`) lists every
  `docs/plans/*.run.md` on a given ref/checkout as a table (slug, status, repairs, PR, last PASS SHA) and a "waiting on
  Rafał" view; malformed or legacy run files are reported, not crashed on. Existing run files get the block filled
  from their content.
  - Proof: `ledger.test.mjs` (fixtures for valid, legacy, malformed, `--ref`); `node .claude/skills/agent-ops/ledger.mjs`
    and `--ref origin/develop` output pasted in the run record; all 6 run files on the branch parse with no problem.
- AC-4: `metrics.mjs` takes review rounds from the run record of the PR's branch when present, falling back to the
  PR-body marker; the "marker missing" breach only fires when neither exists. Tests cover both sources and the
  fallback.
  - Proof: `metrics.test.mjs` cases: record only, marker only, both (record wins), neither (breach), malformed record
    with marker (marker), duplicate branch records (marker, listed).
- AC-5: Phase-1 leftover: `pnpm lint` is part of `check:gate` everywhere it is spelled out (`checks.md`, `CLAUDE.md`
  "Checks before a PR", agent prompts that quote the command); one source of truth, others link to it where possible.
  - Proof: `grep -rn "format:check" CLAUDE.md .claude docs/agents --include='*.md'` shows no gate spelling or gate
    result line without `lint` (excluding retros and LEARNINGS history).
- AC-6: Phase-1 leftover: lessons now enforced by `tools/oxlint` rules (`tester/direct-worker-fetch`,
  `implementer/api-error-codes`, and any money-as-float lesson) move to `LEARNINGS-archive.md` as ``Covered by `tools/oxlint/README.md`.`` (or the exact rule path form the lint accepts; extend the `agent-docs.mjs` status
  grammar with tests if needed).
  - Proof: both lines in the archive under their headings with that status; `agent-docs --check` ok. No money-as-float
    lesson exists in `LEARNINGS.md` or the archive at base (`grep -in float` finds none), so none moves.
- AC-7: Rule "never say it twice": `agent-docs` documents an optional `[enforce: lint|test|hook|check|prose]` tag on
  active lesson lines (lint-validated, with tests); the retro and improver prompts say that a lesson seen a second time
  with `prose` (or no tag) must be proposed as a lint rule, test, hook or check — prose only with a written reason.
  Keep both prompts within the existing word budget (replace text).
  - Proof: `agent-docs.test.mjs` cases for each tag rule (Phase 4); `wc -w retro.md improver.md` at or below base
    (418 and 311).
- AC-8: `node .claude/skills/agent-docs/agent-docs.mjs --check`, all agent-ops/agent-docs/sdlc-state tests, and the
  full gate pass at the final head; no product code, no `.claude/settings.json` change.
  - Proof: final gate table in the run record on the final head; `git diff --stat <base>..HEAD` lists only the
    allowed paths.

## Research decision

- Sources / date (2026-12-05): humanlayer/skills `rpi` (https://github.com/humanlayer/skills,
  `plugins/rpi/skills/rpi/references/implement-outline/process.md`, `workflow.md`); Factory Workstreams tasks
  (https://docs.factory.com/workstreams/tasks). Both from the lead's brief; not re-fetched.
- Recommended option (adopted): RPI's phase format with `Automated`/`Manual verification` checkboxes and progress kept
  in the plan itself (ticked items, ✅ on a finished phase heading), fresh context per stage, resume at the first
  incomplete phase, document precedence. Factory's task record: one record per task, a fixed status set, "waiting on
  you" as a derived view, only the orchestrator writes status. Repo pieces reused, not duplicated: the
  `templates/{spec,run,findings}.md` files, `metrics.mjs` and its test style, the `agent-docs.mjs` line lint, the
  `check:` classes.
- Decisions taken by default (reversible, in scope):
  - D-1 Block format: YAML-subset frontmatter, flat `key: value` lines, fixed keys, parsed by our own strict parser.
    `oxfmt` reformats frontmatter as YAML (probe on 2026-12-05: it collapses extra spaces and rewrites `"a: b"` as
    `'a: b'`), so the parser accepts plain, single- and double-quoted scalars; free text avoids `:` and `#` anyway.
  - D-2 Keys and grammar (in this order): `slug` (equals the file stem), `branch`, `pr` (`none` or a positive
    integer), `status` (the AC-2 set), `repairs` (`0/2`, `1/2`, `2/2`), `active_cycle` (`none`, `1`, `2`; not above
    the repairs started), `verifier` and `ui_critic` (`none` = not reviewed yet, `n/a` = not required (ui_critic
    only), or `rounds=<n> verdict=<PASS|FAIL> sha=<40 lowercase hex>`, the last full head the reviewer judged), `next`
    (one line: who does what next).
  - D-3 Status ownership: the lead has no Edit or Write tool (`lead.md` frontmatter), so "only the lead edits status"
    means the lead decides the block's values and puts them in the brief; the maker writes them unchanged in its next
    commit and never changes `status` on its own. Reviewers do not commit (verifier works read-only in its own
    worktree): their verdicts reach the block and the history table through the lead's next maker brief. Giving the
    lead Edit was rejected: it would let the orchestrator edit maker worktrees while makers run.
  - D-4 Merged and closed PRs: a record committed before merge cannot say `done` without a commit after PASS. The
    ledger derives it instead: with `--gh` it shows `done (PR merged)` or `canceled (PR closed)` next to the recorded
    status, Factory's derived view. The 5 backfilled records say `done`, because their PRs merged.
  - D-5 Recording a PASS: the lead's brief has the maker commit `verifier: rounds=<n> verdict=PASS sha=<passed head>`
    after the PASS; SDLC.md already requires the diff-only recheck of that record-only commit, and that recheck is
    not a new round. No SDLC rule changes.
  - D-6 "Never say it twice" is machine-checked too: `agent-docs --check` requires an `[enforce: …]` tag on an active
    lesson citing two or more refs, and a reason on `prose`. No active lesson has two refs at base, so nothing breaks.
    This tightens AC-7's "lint-validated"; drop it only if Rafał objects.
  - D-7 One parser: `parseRunRecord` and `readRunRecords` live in `ledger.mjs`; `metrics.mjs` imports them.
  - D-8 Lint rules live in `tools/oxlint/**`, outside the improver scope, so the improver proposes them (to the lead,
    who routes them to the implementer); it builds tests, hooks and `check:` classes itself.
- Lead decisions on the open questions (2026-12-05): D-3, D-6 and D-8 stay as written. F-5: archiving
  `tester/direct-worker-fetch` keeps its `waitUntil` clause active as the new lesson `tester/waituntil-races` (same
  ref). F-6: `planner.md` gets one replaced line saying the planner runs the baseline and commits its three files.
  F-1 and F-2 stay deferred.
- Assumptions / unknowns: run records of merged PRs are on `origin/develop`, so `metrics.mjs` reads them there; the
  workflow files and the root `README.md` that spell the gate without `lint` are out of scope (F-1, F-2).
- Alternatives: a fixed key list in a fenced code block (oxfmt leaves it alone, but it is not where tools expect
  metadata); a JSON sidecar file per task (a second file to keep in step with the prose record).

## Plan

Precedence when documents disagree: Acceptance and non-goals above > this plan > research > the request. The maker
(the improver) ticks each item and marks a finished phase heading ✅ in the same commit as the work; a resumed maker
starts at the first phase without ✅. Word budgets are `wc -w` at base `14546b2`: planner 426, implementer 487, lead
1415, retro 418, improver 311.

### Phase 0: contract and baseline ✅

- Result: this contract, the run record and the findings register are committed; the baseline is green on the base.
- Files: `docs/plans/agents-task-ledger{.md,.run.md,.findings.md}`.
- Automated verification:
  - [x] `pnpm install --frozen-lockfile && pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force` exit 0 on `14546b2`
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` ok; `node --test '.claude/skills/agent-ops/*.test.mjs'` 21/21
- Manual verification:
  - [x] AC-1..AC-8 copied verbatim from the brief

### Phase 1: plan phases in the spec template and prompts (AC-1) ✅

- Result: specs written from the template carry phases with checkboxes; the planner writes them, the implementer
  follows and ticks them.
- Files:
  - `docs/agents/templates/spec.md`: replace `## Implementation / tests / risks` with `## Plan`: the precedence line,
    the tick-and-✅ rule, the resume rule, and one phase skeleton (`### Phase n: <name> (AC-n)`, `- Result:`,
    `- Files:`, `- Automated verification:` with `  - [ ] <command → expected>`, `- Manual verification:` with
    `  - [ ] <what a person or reviewer looks at>`). Keep "happy/empty/error tests" as a line in the skeleton.
  - `.claude/agents/planner.md`: in the `## Plan format` block replace `## Changes`, `## Steps` and `## Tests` with
    one `## Phases` entry that points to the template and keeps the `check:fields` sentence (step 1 of the first phase
    seeds the field). Net words at or below 426.
  - `.claude/agents/implementer.md`: replace "Read the plan file first when the lead gives one." with one or two
    lines: work the plan phase by phase from the first heading without ✅, tick items and mark the heading ✅ in the
    commit that finishes the phase; on conflict AC/non-goals > plan > research > request. Net words at or below 487.
- Automated verification:
  - [x] `wc -w .claude/agents/planner.md .claude/agents/implementer.md` → at most 426 and 487
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` → `agent-docs: ok`
  - [x] `pnpm format:check` → ok
- Manual verification:
  - [x] no sentence in `planner.md` or `implementer.md` still describes the numbered `## Steps` format
  - [x] the template skeleton matches the phase format this plan uses

### Phase 2: `pnpm lint` in every spelled-out gate (AC-5) ✅

- Result: one gate definition with lint; every other mention links to it or repeats it exactly.
- Files:
  - `.claude/skills/agent-handoff/checks.md` `## check:gate` Run line:
    `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` (the source of truth; `--force` sentence unchanged).
  - `CLAUDE.md`: the condition gains "lint"; the line becomes
    `- Checks before a PR: \`check:gate\` (\`.claude/skills/agent-handoff/checks.md\`): \`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test\`.`
  - Result lines that list gate parts get `lint`: `implementer.md` (`GATE:`), `designer.md` (`GATE:`), `verifier.md`
    (`GATE:`), `tester.md` (`RESULTS:`).
  - Out of scope, registered (F-1, F-2): root `README.md` lines 32 and 167; `deploy-staging.yml` and
    `deploy-production.yml` gates without lint.
- Automated verification:
  - [x] `grep -rn "format:check" CLAUDE.md .claude/agents .claude/skills/agent-handoff docs/agents/*.md docs/agents/templates` → every gate command or gate result line also names `lint`
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` → ok
- Manual verification:
  - [x] `CLAUDE.md` still reads as one bullet inside its `<important if>` block

### Phase 3: archive the lessons oxlint now enforces (AC-6) ✅

- Result: active lessons hold only what no machine check covers.
- Files: `docs/agents/LEARNINGS.md`, `docs/agents/LEARNINGS-archive.md`. Move `tester/direct-worker-fetch` under the
  archive's `## tester` and `implementer/api-error-codes` under `## implementer`, text and refs unchanged, each ending
  ``Covered by `tools/oxlint/README.md`.`` The existing status grammar accepts any existing path, so `agent-docs.mjs`
  needs no change for this. No money-as-float lesson exists; record that in the run record.
- Automated verification:
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` → ok
  - [x] `grep -c 'direct-worker-fetch\|api-error-codes' docs/agents/LEARNINGS.md` → 0
- Manual verification:
  - [x] F-5 (the `waitUntil` clause the rule does not cover) stays active as `tester/waituntil-races` (lead decision)

### Phase 4: `[enforce: …]` tag and the "never say it twice" rule (AC-7) ✅

- Result: an active lesson can name the mechanism that will enforce it; a lesson seen twice must name one, and
  `prose` needs a reason.
- Files:
  - `.claude/skills/agent-docs/agent-docs.test.mjs` first (see it fail), then `agent-docs.mjs`. Grammar: an active
    line may end, after its refs, with ` [enforce: lint]`, `test`, `hook`, `check`, or ` [enforce: prose — <reason>]`.
    Problems: unknown value, wrong case, two tags, the tag anywhere but the end, `[enforce:` inside the instruction
    text, a tag on an archive line (the status clause replaces it), `prose` without a reason, a reason on a non-prose
    tag, an active line citing two or more refs (retros or `pre-retro:` sources) without a tag. Keep the existing
    `LESSON` regex groups working for the archive.
  - `.claude/skills/agent-docs/SKILL.md` `## Lessons`: document the tag, its meaning (the mechanism the improver
    should build; `prose` stays a prompt line), and the two-refs rule; list the new `--check` problems.
  - `.claude/agents/retro.md`: replace "The improver acts on lessons seen twice or more and on breaches." with a line
    of the same length: a lesson seen twice gets an `[enforce: lint|test|hook|check]` tag, or `prose — <reason>`; the
    improver acts on tagged lessons and breaches. At or below 418 words.
  - `.claude/agents/improver.md` step 2: replace the "smallest change … a sentence in an agent prompt, a check …, a
    hook, or a skill" sentence with: build what the lesson's tag names (a test, hook or `check:` class); propose a
    lint rule to the lead (`tools/oxlint/**` is outside your paths); a prompt sentence only for `prose` with its
    reason. At or below 311 words.
- Automated verification:
  - [x] `node --test '.claude/skills/agent-docs/*.test.mjs'` → new cases fail before the script change, pass after
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` → ok on the real docs
  - [x] `wc -w .claude/agents/retro.md .claude/agents/improver.md` → at most 418 and 311
- Manual verification:
  - [x] every problem message names the line and says how to fix it

### Phase 5: run record block, parser and backfill (AC-2, AC-3 backfill) ✅

- Result: every run record starts with the block from D-2; one parser reads it.
- Files:
  - `.claude/skills/agent-ops/ledger.test.mjs` first, then `.claude/skills/agent-ops/ledger.mjs` exporting
    `parseRunRecord(text, fileName)` → `{ record }`, `{ legacy: true }` (no block) or `{ problems: [...] }`; never
    throws. Fixed key order is not required; key set is. Use a `Map` or null-prototype object.
  - `docs/agents/templates/run.md`: the block at the top (template values `status: todo`, `pr: none`,
    `repairs: 0/2`, `active_cycle: none`, `verifier: none`, `ui_critic: n/a`), then one line: the lead sets `status`
    through its brief and the maker writes it; makers append history rows; field grammar as D-2. Remove the
    `- Stage:`, `- Repairs started:` and `- Active repair:` bullets the block replaces; keep the "never reset on
    resume" rule next to the block.
  - `.claude/agents/lead.md`: one line in step 2, replacing "Assign the durable run and findings paths" wording:
    you alone set a run record's `status` (`docs/agents/templates/run.md`), through the brief; makers write it and
    append history rows; `node .claude/skills/agent-ops/ledger.mjs` lists tasks and what waits on Rafał. At or below
    1415 words.
  - Backfill, from each file's own content plus `gh pr list --state all --head <branch> --json number,state` and the
    PR body's "Review history" if present (`gh pr view <n> --json body`); a value with no source is `none`, never a
    guess. Remove each file's `Stage`/`Repairs started`/`Active repair` bullets the block replaces; touch nothing else:
    `agent-ops-tmpdir-symlink` (`fix/agent-ops-tmpdir-symlink`, #131), `astro-generated-drift`
    (`fix/astro-generated-drift`, #130), `claude-md-conditional` (`chore/claude-md-conditional`, #129),
    `oxlint-lesson-rules` (`chore/oxlint-lesson-rules`, #132), `production-resources` (`chore/production-resources`,
    #124), all merged → `status: done`; and `agents-task-ledger.run.md` (already has the block).
- Tests (`ledger.test.mjs`, `check:adversarial`): the filled template parses; legacy (no `---`); empty file; block not
  closed; CRLF and a UTF-8 BOM accepted; oxfmt's single-quoted and a double-quoted value unquoted; duplicate key;
  unknown key, including `__proto__`; missing key; `slug` not equal to the file stem; status outside the set and
  wrong case; `repairs` `3/2`, `1/3`, `01/2`, `-1/2`; `active_cycle` above repairs; `pr` `#12`, `0`, `12a`;
  `verifier` with a 7-character, uppercase or 41-character SHA, verdict `pass`, `rounds=-1`; `ui_critic: n/a` allowed,
  `verifier: n/a` not; a later `---` in the body ignored; a value containing ` #`.
- Automated verification:
  - [x] `node --test .claude/skills/agent-ops/ledger.test.mjs` → red before `ledger.mjs`, green after
  - [x] a one-off `node -e` over `docs/plans/*.run.md` with `parseRunRecord` → 6 records, 0 problems, 0 legacy
  - [x] `wc -w .claude/agents/lead.md` → at most 1415; `agent-docs --check` ok; `pnpm format:check` ok
- Manual verification:
  - [x] each backfilled value traces to the file, `gh` output or `none` (list the sources in the run record)

### Phase 6: ledger listing and the waiting view (AC-3) ✅

- Result: one read-only command shows every task's state and what waits on Rafał.
- Files: `.claude/skills/agent-ops/ledger.mjs` CLI and `readRunRecords`, tests first; `.claude/skills/agent-ops/SKILL.md`
  gets a `## Ledger` section; the "Both scripts only read" sentence becomes "Every script here only reads".
  - `node .claude/skills/agent-ops/ledger.mjs [--root <dir>] [--ref <git-ref>]... [--remotes] [--gh] [--format md|json]`
  - No `--ref`: the working tree's `docs/plans/*.run.md` under `--root` (default: the repo the script is in).
    `--ref`: `git ls-tree -z --name-only <ref> -- docs/plans/` and `git show <ref>:<path>`. `--remotes`: `origin/develop`
    plus every `refs/remotes/origin/*` branch (`git for-each-ref`); when several refs hold the same slug, the record
    whose `branch` equals that ref's branch wins, else the first ref listed. `--gh`: `gh pr view <n> --json state`
    per record with a PR, adding the derived status of D-4. All through `execFileSync` with fixed argument arrays;
    no fetch, no writes.
  - Output: a table `slug | status | repairs | PR | last PASS SHA (verifier, ui-critic; 7 chars) | next`; then
    `## Waiting on Rafał`: records with status `waiting_on_rafal` or `blocked`, with `next`; then `## Problems`: one
    line per legacy or malformed file with its reason. Exit 0 when it listed (problems included); 2 on a usage error;
    1 when a ref does not resolve, with a one-line message.
- Tests: table and waiting view from a temp dir with valid, waiting, blocked, legacy and malformed files; `--ref`
  against a temp git repo (commit fixtures, then change the working tree to prove the ref is read); slug precedence
  across two refs; a missing ref → exit 1 with a message, no stack trace; `--gh` stays untested against the network:
  test the pure function that merges a PR state into the derived status.
- Automated verification:
  - [x] `node --test '.claude/skills/agent-ops/*.test.mjs'` → all green
  - [x] `node .claude/skills/agent-ops/ledger.mjs` and `--ref origin/develop` → outputs pasted into the run record
        (`origin/develop` shows 5 legacy files until this PR merges)
- Manual verification:
  - [x] the waiting view is readable without the table

### Phase 7: metrics read review rounds from run records (AC-4) ✅

- Result: review rounds come from the run record of each PR's branch, the marker is the fallback, and the missing
  breach fires only when both are absent.
- Files: `.claude/skills/agent-ops/metrics.test.mjs` first, then `metrics.mjs`:
  - `summarize({ …, records = [] })`: records indexed by `branch`; a PR's rounds come from its record when that
    record parses and its `verifier` is not `none` (`{ verifier, uiCritic, last, source: 'run' }`, `ui_critic: n/a`
    and `none` count 0), else from `parseReviewMarker` (`source: 'marker'`). Two records for one branch: neither
    counts, the branch is listed under `rounds.conflicts`.
  - Rename `markerMissingAfterCutoff` to `roundsMissingAfterCutoff`; breach text
    `review rounds not recorded after #120 (no run record or marker): …`. The md line names the source counts
    (`run record n, marker m`).
  - CLI: `readRunRecords` from `ledger.mjs` at `origin/develop`; header comment lists `git ls-tree` too.
  - `.claude/skills/agent-ops/SKILL.md` metrics table: Review rounds source = run record block `verifier:`, marker as
    fallback; Marker coverage row becomes "PRs above #120 with neither". `docs/agents/OPTIMIZATION.md` "Review rounds"
    bullet says the same in one line.
- Tests: record only; marker only; both (record wins); neither after #120 (breach) and before (no breach); malformed
  record plus marker (marker); record with `verifier: none` plus marker (marker); duplicate branch (conflict, marker);
  existing test expectations updated for the rename only.
- Automated verification:
  - [x] `node --test .claude/skills/agent-ops/metrics.test.mjs` → red before, green after
  - [x] `node .claude/skills/agent-ops/metrics.mjs --since 2026-12-04` → runs; output pasted into the run record
- Manual verification:
  - [x] the deployer prompt and the marker stay unchanged (non-goal)

### Phase 8: final gate and scope (AC-8) ✅

- Result: everything green on the final head, only allowed paths changed.
- Files: `docs/plans/agents-task-ledger.run.md` (gate table, ledger and metrics output, word counts, SHA).
- Automated verification:
  - [x] `pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force` → exit 0
  - [x] `node .claude/skills/agent-docs/agent-docs.mjs --check` → ok
  - [x] `node --test '.claude/skills/agent-ops/*.test.mjs' '.claude/skills/agent-docs/*.test.mjs' docs/agents/sdlc-state.test.mjs` → all green
  - [x] `git diff --name-only 14546b2..HEAD` → only `.claude/agents/**`, `.claude/skills/**`, `CLAUDE.md`, `docs/agents/**`, `docs/plans/*`
  - [x] `git diff 14546b2..HEAD -- .claude/settings.json .claude/hooks` → empty
- Manual verification:
  - [x] `git status --porcelain` clean after the gate (no `.astro` churn)

## Data and money

No schema, migration, amount or ledger change. The scripts read Markdown and git objects only.

## Risks

- A frontmatter block that oxfmt rewrites differently from the probe (quotes, folded lines) → a record reported
  malformed. Noticed by Phase 5's round-trip: run `pnpm format` on the backfilled files, then parse them.
- Records drift from reality again (status not updated). The ledger's `--gh` view and the backfill make the drift
  visible; metrics fall back to the marker, so the breach still shows missing data.
- D-6 makes the next retro that cites a lesson twice add a tag; `agent-docs --check` says how. If Rafał rejects D-6,
  remove that one check and its tests.
- A parser that throws on odd input would hide every other record: every parse path returns problems; the tests feed
  each malformed case.
- Prompt budgets: replacing text could drop a rule. The reviewer diffs each prompt against base and checks every
  removed sentence is restated or obsolete.
