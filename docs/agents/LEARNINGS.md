# Learnings

Lessons from retrospectives, grouped by the agent they apply to. One line each, ending with the retro files that
reported it. `improver` acts on lessons with two or more retros and marks them "Addressed in #<PR>" once an agent
change covers them.

## lead

- Briefs for status/priority doc edits state the doc's invariants (statuses only from the legend, summary priority = highest open row, PARITY.md and roadmap agree), not only the rows to change. (2026-12-03-parity-refresh)
- When round 2 fails only on small, targeted findings, send the fixes and ask the owner in one message whether to skip a third round, listing what was not re-reviewed. (2026-12-03-parity-refresh, 2026-12-03-kumo-foundation) Addressed in #72.
- The two-round limit stopped three PRs in one batch (#97, #93, UI polish) and the user chose a third round or merging as-is each time; record each choice and propose a recalibrated rule (for example a third round by default for hooks and shared components). (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105) Addressed in #105 (option (b)): the user chose to keep two rounds, with every class of check listed in the first review brief and one extra round the lead may grant when round 2 is narrowing.
- When verifier and ui-critic run in parallel, assign each its own dev/e2e port in the brief so neither skips e2e or tests the other's server. (2026-12-03-kumo-foundation) Addressed in #72.
- Give every reviewer in a brief its own worktree path, `scratchpad/wt-<role>-<tag>`; reviewers use only worktrees they created and never run `review-env up` in, edit or remove another agent's. (2026-12-03-transfer-edit, 2026-12-04-staging-batch-93-99) Addressed in #105 (`review-env` owner marker).
- Before planning UI that mirrors moneymatter, capture the live moneymatter.app demo in headless Playwright and link the screenshots in the brief. (2026-12-03-transfer-edit)
- When the same test flakes in CI a second time, open an investigation task instead of re-running it again. (2026-12-03-test-speed-and-hydration) Followed in #99: the `delete-account.spec.ts` flake did not reproduce (90/90); the likely cause is a dev server shared between agents, which #94 (`dev-port`) addressed, and the hydration-wait timeout now reports pending requests. It flaked once more only locally (designer's run on 5180 during #115; CI green), which does not count as a CI flake.
- Treat `.claude/hooks/guard.mjs` as a guardrail, not a boundary: one review round per hook change, then merge with known limits written down; real protection is GitHub rulesets (`staging` still allows direct pushes; ask the user to block them). Same root cause as the static guard lesson under tester. Recurring: #101 and #104 grew the hook to 412 lines, known limits still listed; the staging deploy check (`chore/staging-deploy-pinned`) needed 4 rounds for the same reason. (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105, 2026-12-04-staging-batch-107-111) Hook gaps addressed in #95 (pushes of `HEAD`/`@` from main, fail closed on error) and #97 (push found by git subcommand, known limits listed in the PR). The one-round rule is in `lead.md` since #105. Parser part addressed in `chore/agent-lessons-112` (tester, implementer, verifier: tool's own resolver or fail-closed allowlist).
- After merging the base branch into a PR branch, the gate in the brief runs with `--force` so no result is a turbo cache hit from another checkout. (2026-12-04-staging-batch-93-99) Addressed in #105.
- Never relay the user's approval to another agent for a merge or deploy; ask the user, or use the gated `staging` merge. (2026-12-04-staging-batch-93-99) Gated merge in #101 and #104.
- While review fixes are pending on a PR the user may merge, mark it as a draft (`gh pr ready --undo`) and say why in the body; #101 merged early and the gate had gaps until #104. (2026-12-04-staging-batch-101-105)
- After resuming agents that a usage limit cut off, have each stop the servers and worktrees it started (`review-env down`, `lsof -i :<port>`) before continuing; a server on 5220 was left running for about 2 hours. (2026-12-04-staging-batch-101-105)
- Route each task by the paths it changes: the improver edits only `.claude/` and `docs/agents/`; code and config files (including `.impeccable/`) go to the implementer. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- Agent definitions and hooks load from the main checkout: at session start and after every merge, check it is on `staging` and fast-forwarded to `origin/staging` (`git -C <main> status -sb`); it was on `main`, 249 commits behind. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- Name one merger per PR: if the user merges (hard stop, or they said so), do not send the deployer; the deployer re-checks `gh pr view <n> --json state` right before a gated merge. Applies to deployer too. Raced twice (#106, #110). (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112` (lead and deployer).
- A commit after the last PASS gets a diff-only verifier check before merge; listing it as unreviewed in the PR body is not enough (#113's body listed `29a0dcd`, a symlink check and timeout change, and it merged unreviewed). (2026-12-04-staging-batch-113-115) Addressed in `chore/agent-lessons-116`.
- Before parking a known bug as out of scope, check whether the PR's new UI or copy touches its path; if it does, fix it in the PR (#115 round 2 failed on a parked zero-balance rate bug). (2026-12-04-staging-batch-113-115)
- Write tool steps in a brief from the tool's current `SKILL.md`: `review-env up` creates the reviewer's worktree and refuses one it did not create, so never brief `git worktree add` first. (2026-12-04-staging-batch-113-115) Addressed in `chore/agent-lessons-116`.
- A UI PR body carries the ui-critic's final screenshots (light, dark, phone) so the merge-risk check has evidence; #115 scored high partly for lacking them. (2026-12-04-staging-batch-113-115)

## researcher

## planner

- A new doc that repeats another's data (roadmap vs PARITY.md priorities) names one as the source, or lists the fields that must match. (2026-12-03-parity-refresh)
- Write the plan inside your own worktree, never in the main checkout. (2026-12-03-kumo-foundation)
- When a feature shows a field (payee, tags, notes), the plan's review and e2e seed set it on the rows the feature shows, with extreme values (long and many tags), from step 0; same miss as the designer and ui-critic extreme-content lessons. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- Shaping a masking or privacy feature: list every non-figure tell (status words, colours, progress bars, empty lines, layout height) and get the owner's decision on each before building. (2026-12-03-sidebar)
- Format docs with `pnpm format` (oxfmt) and run `pnpm format:check`; never Prettier. Applies to every agent that edits docs. (2026-12-03-test-speed-and-hydration)
- Run `git worktree list` before pushing; if another worktree holds the branch, push from it or from a new branch, never a detached tip. Applies to every agent that pushes. (2026-12-03-test-speed-and-hydration)

## porter

## implementer

- After editing PARITY.md or the roadmap, re-check the whole file: statuses only from the legend, summary rows match detail rows, priorities match across both docs, ASCII only. (2026-12-03-parity-refresh)
- `pnpm typecheck` regenerates `apps/site/.astro/*`, which then fails `format:check`; run `pnpm format` before the gate, never commit unrelated `.astro` churn. (design pass, 2026-12-02)
- After `shadcn add`, review the `package.json` and import diff: drop stray packages (`cn`, `next-themes`) and point imports at `@/lib/utils`. (2026-12-03-kumo-foundation)
- A new custom Tailwind theme utility (`text-caption`) gets registered with tailwind-merge in `cn`, plus a unit test that it survives next to a colour class. (2026-12-03-kumo-foundation)
- Server-rendered dates cover every time zone or wait for hydration: invisible UTC, -12h and +14h placeholders under the local value (`LocalDateTime`), server labels only for what holds in every zone (before load day minus one), "today" and "overdue" on the client (`useLocalToday`, `isOverdue`). Fixed in #96 and #98; still UTC pending a user time-zone decision: Budget and Analytics default month, goals overdue flag, rates default date. (2026-12-03-test-speed-and-hydration, 2026-12-04-staging-batch-93-99) Addressed in #105 (implementer rule, verifier checks under four `TZ` values).
- A figure drawn over an input shows exactly what the input holds: the input's real value, or a controlled input with `autoComplete="off"` (Firefox restores values without `onChange`), and no rounding (`Money exact`). Applies to designer too. (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105) Firefox part addressed in #105, rounding in `chore/agent-lessons-112` (implementer and designer).
- Every figure, including a read-only value inside a form, renders through `Money` so Hide amounts masks it. Applies to designer too. (2026-12-04-staging-batch-113-115)
- An API error the web branches on carries a machine-readable code; the web never parses English message text. (2026-12-04-staging-batch-113-115)

## designer

- Run the app on its own port (`pnpm -F @mt/web dev --port 518x --strictPort`) and add that origin to the local `apps/api/.dev.vars` `TRUSTED_ORIGINS`; 5173 is often another session's. (design pass, 2026-12-02) Addressed in `chore/agents-token-budget` (`review-env` skill). Addressed in #72.
- Changing a shared component (`ui/`, `Money`): check every consumer at phone width in light and dark, and measure layout shift on every toggle at 375 and 768 before handover. (2026-12-03-kumo-foundation, 2026-12-03-sidebar) Addressed in #87. Recurring: the #115 account dialog jumped when the type toggle showed the credit limit field; fields that appear with a toggle count too. (2026-12-04-staging-batch-113-115) Addressed in `chore/agent-lessons-116`: #87's rule sat under shared components and named only global toggles, so the account type select was not measured; designer and ui-critic now measure every control that shows or hides content on every changed screen, and the designer reports each in `SHIFT`.
- Style third-party SVG (Recharts) against its rendered DOM (inline styles beat attribute selectors) and Tab through it to catch keyboard defaults (`accessibilityLayer`, `tabIndex`). (2026-12-03-kumo-foundation)
- Geometry that must fit to the pixel is checked in the Linux Playwright image or CI before handover: Linux Chromium rounds glyph advances to whole pixels; shrink-to-fit amounts use `geometricPrecision`. Applies to tester too. (2026-12-04-staging-batch-93-99)
- Save screenshots under your own worktree (`.design-review/` or the scratchpad), never `.playwright-mcp/` in the main checkout. (2026-12-03-kumo-foundation)
- Before handover, try extreme content: long unbreakable notes, many and long tags, cross-currency transfers, account-filtered and trash views, at phone width; skeletons match the loaded field count. Recurring: #111's seed set no tags, so titles vanishing beside tags reached review. (2026-12-03-transfer-edit, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- Never print `.dev.vars` or other secret files; list key names only. Applies to every agent. (2026-12-03-transfer-edit)
- The design stop hook flags `legacy/moneymatter/` files although `ignoreFiles` lists them; the user approved ignoring that folder, so note those findings as covered and add no per-file `ignoreValues`. Recurring: per-file suppressions were left uncommitted and unformatted in the main checkout. (2026-12-03-transfer-edit, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.

## tester

- Run e2e with `E2E_PORT=<port> pnpm -F @mt/web e2e` on your own port (in `TRUSTED_ORIGINS`); `reuseExistingServer` would otherwise test another session's code. `auth.spec.ts` "without email or OAuth secrets" fails whenever the local `.dev.vars` has those secrets. (design pass, 2026-12-02; 2026-12-03-kumo-foundation) Port part addressed in #72.
- "Cannot find module" / "Failed to resolve import" for a package that is in `pnpm-lock.yaml` means a stale local
  `node_modules`, not a code bug: run `pnpm install --frozen-lockfile --force` and re-run before reporting. (setup PR #53)
- A test that probes rendered state (axe, computed colour) asserts its target rendered and is seen failing once on a known-bad value; axe skips SVG text, so check chart text contrast separately. (2026-12-03-kumo-foundation)
- A "nothing moves on toggle" rule gets an e2e test from the start that measures boxes before and after the toggle at 375, 768 and desktop widths. (2026-12-03-sidebar)
- Run part of the e2e suite with `E2E_PORT=<port> pnpm -F @mt/web e2e e2e/<name>.spec.ts`: file paths, no `--` (runs everything), no bare words (matched against the absolute path), never without `E2E_PORT` (5173 is the owner's), never in the main checkout. Applies to every agent that runs e2e. (2026-12-04-staging-batch-93-99, 2026-12-04-staging-batch-101-105) Addressed in #105; recurring: a verifier ran e2e on 5173, and while writing #105 the improver ran `pnpm -F @mt/web e2e -- --list` in the main checkout (real tests on 5173). Enforced in #108: outside CI, both Playwright configs refuse to start without `E2E_PORT`, on 5173 or 4321, or from the main checkout (`E2E_ALLOW_MAIN_CHECKOUT=1` overrides); docs in `chore/dev-port-doc-108`.
- Count page requests in the test process with Playwright listeners, never from the browser's resource timing buffer (capped at 250 entries). (2026-12-04-staging-batch-93-99)
- Regex lint tests and static source guards: list the cases to catch and to ignore first and add each as a fixture (colour rules: bracketed colours, 8-digit hex, HTML entities; hydration guard: default router pages, code-split nested routes, aliased or destructured imports, same-named non-React identifiers). If a guard needs a second scoping round or passes about 200 lines, ask the lead whether a runtime check should replace it. Applies to implementer too. (2026-12-03-kumo-foundation, 2026-12-03-test-speed-and-hydration, 2026-12-04-staging-batch-93-99) Addressed in #94 for tests; recurred in the guard hook (#97, see lead) and in the staging deploy check, which mirrors wrangler's config parsing: use the tool's own resolver or an allowlist of reviewed keys from round 1, never a growing denylist. Recurring (2026-12-04-staging-batch-107-111). Addressed in `chore/agent-lessons-112` (tester, implementer, verifier).
- Keep every test well under its timeout for CI runners about 2x slower: API suite shared setup in `beforeAll` instead of only raising `testTimeout`; e2e one page or surface per test with data seeded through `/api`. (2026-12-03-agent-team-and-deploy-fix, 2026-12-03-transfer-edit; same incident. 2026-12-03-a11y-split; second separate incident) Addressed in #80.
- Bring the e2e and API tests already over the time budget (a third of the timeout) under it, slowest first. (2026-12-03-full-width) Addressed in #90.
- When a CI job's run time passes two-thirds of its `timeout-minutes` (`ci.yml` e2e: up to 13m14s of 15, 88%), report it and split or speed up the job before raising the limit. (2026-12-04-staging-batch-113-115)
- API tests call the Worker through the direct `worker.fetch` helper in `apps/api/test/helpers.ts`, never `SELF.fetch` (it slows with every call in a file); test `waitUntil` races separately, because the helper waits for them. (2026-12-03-test-speed-and-hydration)
- Never add a retry, longer wait or re-press to make a test pass until you know why the first try failed; write the cause in the handover, and report an app bug instead of hiding it. (2026-12-03-test-speed-and-hydration)
- Before pushing a fix to a PR branch, check `gh pr view <n> --json state`; if it is not open, branch from `origin/staging` and open a new PR. Applies to every agent that pushes. (2026-12-03-a11y-split, 2026-12-04-staging-batch-101-105) Addressed in #105 (`gh pr list --head <branch> --state all`), and in `deployer.md` by #107: fully addressed.

## verifier

- Run the full checklist in round 1 so round 2 finds no new class of issue (docs: legend terms, summary vs detail, cross-doc agreement, claims backed by code; UI: keyboard and focus on every widget). (2026-12-03-parity-refresh, 2026-12-03-kumo-foundation) Addressed in #72.
- When another agent's dev server holds the port, run e2e on a free one (`E2E_PORT=<port>`, listed in `TRUSTED_ORIGINS`) instead of skipping it. Check the port is free (`lsof -i :<port>`) before starting, and stop every server you started before you finish; applies to tester, designer and ui-critic too. (2026-12-03-kumo-foundation, 2026-12-03-test-speed-and-hydration) Addressed in #72 (skip part) and #94 (`dev-port` hands out only ports nothing answers on; a hook check was dropped because it weakened the guard).
- When a diff or a conflict resolution touches `.github/workflows/`, read every changed `uses:` and `run:` line and check the action references; PR CI does not run the deploy workflows. (2026-12-03-agent-team-and-deploy-fix, 2026-12-03-transfer-edit; same incident)
- Treat a new retry or longer wait in a test diff as a finding until its cause is shown; prove a suspected cause by reverting it and re-measuring. (2026-12-03-test-speed-and-hydration)
- Run `review-env` and its seed from your own worktree on the PR branch, never the main checkout, which seeds with `staging`'s data script. Applies to every reviewer. (2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`: `review-env up --seed` runs the worktree's own seed, and verifier, ui-critic, designer and tester run `seed.mts` from their worktree.

## ui-critic

- Sign up through the UI on a port listed in `TRUSTED_ORIGINS` instead of forging the origin; there are no exchange rates in local D1, so remove any test rates you insert. (design pass, 2026-12-02) Addressed in `chore/agents-token-budget` (`review-env` skill).
- In round 1, Tab through every page, including charts and other third-party widgets, and check that each Tab stop shows a focus ring. (2026-12-03-kumo-foundation) Addressed in #72.
- In round 1, test extreme content: long unbreakable notes, many and long tags, cross-currency transfers, account-filtered and trash views, at phone width, and loading placeholders against the loaded layout; seed your own data when the shared seed lacks a field (this caught #111's blocker). (2026-12-03-transfer-edit, 2026-12-04-staging-batch-107-111) Addressed in `chore/agent-lessons-112`.
- Run browser checks in headless Playwright, never the in-app browser pane (`mcp__Claude_Browser__*`) or Claude in Chrome unless the user wants to watch; applies to designer and tester too. (user request, 2026-12-03; 2026-12-03-transfer-edit) Addressed in #75.
- Check every changed page at 1920 and 2560 wide as well as phone and 1440; applies to designer too. (2026-12-03-full-width)
- On long reviews, append findings to a scratchpad file as you go so a run cut off by a usage limit can resume; applies to verifier and designer too. (2026-12-03-sidebar)
- Run axe with the `wcag21a` tag; it catches `label-content-name-mismatch`. (2026-12-03-sidebar) Addressed in #84 (default in `a11y.spec.ts`).

## deployer

- After every merge to `staging`, watch the "Deploy staging" run to the end and report a failure to the lead straight away. (2026-12-03-agent-team-and-deploy-fix, 2026-12-03-transfer-edit; same incident)
