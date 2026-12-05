# Check classes

Pin and run the required baseline before edits (SDLC.md). Reviewers run each listed class plus any whose trigger the diff hits (mark `added`), without broadening the frozen AC/non-goals. Classify findings against the baseline and register unrelated ones; required red still blocks. All repairs share the persisted 2-cycle budget.

## check:gate

- When: every change. By: implementer, tester, designer (`@mt/web` only), verifier, deployer.
- Run: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Reviewers, and anyone after merging a base branch, add
  `--force` to typecheck and test: turbo replays cached results across checkouts.
- Evidence: pinned base/head SHA, environment, each command result/log and failing lines; final PASS must match current head.

## check:e2e

- When: UI or API changes. By: implementer, tester, verifier, deployer.
- Run: `.claude/skills/dev-port/SKILL.md` step 2. Reviewers prefix `E2E_REUSE_SERVER=1` on the port `review-env up`
  printed. A busy port never means skipping e2e.
- Evidence: specs, port, result.

## check:platform

- When: geometry that must fit to the pixel, or browser-specific input or font behaviour. By: designer, tester,
  ui-critic, verifier.
- Run: Linux (Playwright image or CI) too: Linux Chromium rounds glyph advances to whole pixels; shrink-to-fit
  amounts use `geometricPrecision`. Firefox: `E2E_FIREFOX=1` and `--project firefox` on the e2e command.
- Evidence: platforms, difference.

## check:width

- When: any UI change. By: designer, ui-critic.
- Run: changed screens at 375, 768, 1280, 1920 and 2560, light and dark, with empty, loading and error states; no
  horizontal scroll at 375 (`scrollWidth`).
- Evidence: screenshot paths.

## check:shift

- When: a control shows, hides or resizes content: global toggles (theme, Hide amounts, sidebar), and any select,
  switch, tab, radio or validation that adds a field, hint or error. By: designer, ui-critic, tester.
- Run: a script records the boxes of the dialog or page and its rows, columns, cards and fields before and after
  each control, at 375, 768 and 1280. A global toggle moves nothing; added content moves nothing above it, and its
  dialog keeps its top edge, unless the brief asks for movement. A new "nothing moves" rule gets an e2e test.
- Evidence: control, max shift per width, what moved.

## check:keyboard

- When: a new control or third-party widget (Recharts and similar). By: designer, ui-critic, verifier.
- Run: Tab through each page, charts included: every stop shows a focus ring, nothing invisible takes focus, every
  action is reachable. Library defaults (`accessibilityLayer`, `tabIndex`) are styled or off; style third-party SVG
  against its rendered DOM. axe with `wcag21a`; axe skips SVG text, so check chart contrast by hand. A rendered-state
  probe asserts its target rendered and is seen failing once.
- Evidence: pages tabbed, axe violations, chart contrast.

## check:data-size

- When: a screen shows user data. By: designer, ui-critic, verifier.
- Run: empty; long unbroken text; many long tags; 11-12 digit and negative amounts; cross-currency transfers;
  account-filtered and trash views. Seed `seed.mts --extreme` from your own worktree and add the rest through `/api`.
  Skeletons match the loaded field count.
- Evidence: cases seen, worst screenshots.

## check:fields

- When: a feature shows a field (payee, tags, notes, limits). By: planner, designer, ui-critic.
- Run: each field shown is set on the rows shown, with extreme values; the plan's step 1 adds it to `seed.mts` and
  the e2e seed.
- Evidence: field, row, screenshot.

## check:tz

- When: dates, times, "today" or "overdue". By: verifier.
- Run: web unit tests under `TZ=UTC`, `TZ=Pacific/Kiritimati`, `TZ=Etc/GMT+12` and a real zone
  (`TZ=Europe/Warsaw pnpm -F @mt/web test`).
- Evidence: four results.

## check:hydration

- When: server-rendered dates or times. By: implementer, verifier.
- Run: the server renders in UTC and readers sit anywhere from -12h to +14h, so server markup shows only what holds
  in every zone: `LocalDateTime` (placeholders for the extreme offsets), `useHydrated`, `useLocalToday`, server labels
  only before `loadedOn − 1` (`overdueBefore` in `lib/upcoming.ts`).
- Evidence: each date and how it holds.

## check:privacy

- When: a new figure, or a Hide amounts change. By: implementer, designer, ui-critic.
- Run: every figure, read-only form values included, renders through `Money`, so Hide amounts masks it.
- Evidence: figures checked masked.

## check:docs-invariants

- When: `docs/cloudflare-port/PARITY.md` or `docs/plans/moneymatter-gap-roadmap.md` changes. By: implementer,
  verifier.
- Run: on the whole file: statuses are legend terms (Zrobione, W toku, Brak, Wycinane); each Zrobione row has API,
  web and tests in the code. A summary row's priority is its open rows' highest, Zrobione only when none is open.
  Priorities agree across both docs. PARITY.md is ASCII-only.
- Evidence: mismatches.

## check:retro-facts

- When: `docs/agents/`, `.claude/agents/` or `.claude/skills/agent-*` changes. By: verifier.
- Run: `node .claude/skills/agent-docs/agent-docs.mjs --check` and `node --test '.claude/skills/**/*.test.mjs'` (the
  CI form). In a retro, check
  each fact (rounds, verdicts, SHAs, run IDs, CI and deploy outcomes, who merged, timings) against
  `gh pr view <n> --comments`, `git log` and `gh run view`, and its `- Metrics:` field against a fresh
  `metrics.mjs` run (`.claude/skills/agent-ops/SKILL.md`); an unsourced fact is a major finding. No e2e.
- Evidence: script output, facts and sources.

## check:permissions

- When: `.claude/settings.json` permissions or hook matchers change, or `.claude/hooks/guard.mjs` changes. By:
  verifier.
- Run: parse the settings as JSON; `node .claude/hooks/guard.test.mjs` (with the old-hook comparison it prints);
  check each `deny` entry against the commands the agents' prompts and skills run. Settings changes also get
  `permission-probe.mjs` (`.claude/skills/agent-ops/SKILL.md`), run by the user in `bypassPermissions` and `default`
  modes, since it costs money.
- Evidence: parse result, guard test summary, the probe tables or `not run (cost)`.

## check:workflow

- When: a diff or conflict resolution touches `.github/workflows/`. By: verifier.
- Run: read every changed `uses:` and `run:` line and its action references; PR CI never runs deploy workflows.
- Evidence: lines checked.

## check:test-budget

- When: a new or changed test or CI job. By: implementer, tester, verifier.
- Run: a new or changed test over a third of its timeout is a major finding, because CI runners are about 2x slower.
  Shared setup goes in `beforeAll`; an e2e test covers one page and seeds through `/api`. A CI job past two-thirds of
  its `timeout-minutes` is compared with baseline: fix only an in-scope/direct required-check blocker; otherwise register it for a scoped follow-up, never an automatic optimization detour. A new retry or wait is a finding until its cause is
  shown by reverting it and re-measuring.
- Evidence: slowest test, duration / timeout.

## check:static-guard

- When: a static guard (regex lint, source scanner) or a check that mirrors a tool's parser (wrangler config, shell,
  CSS, frontmatter). By: implementer, tester, verifier.
- Run: first list the cases to catch and to ignore, each with a fixture. A parser mirror built on its own parsing
  plus a denylist is a major finding in round 1: it calls the tool's own resolver or fails closed outside an allowlist
  (the staging deploy check took 4 rounds). On a second scoping round or past about 200 lines, ask the lead about a
  runtime test instead. Reviewers list every missing case in round 1.
- Evidence: the case lists and fixtures.

## check:adversarial

- When: hooks, gates, workflows and parsers. By: verifier.
- Run: bypass forms (quoting, variables, other subcommands, odd paths); for a hook,
  `node .claude/hooks/guard.test.mjs <old guard.mjs>`. The PR lists known limits.
- Evidence: forms tried, results.

## check:security

- When: auth, input handling or secrets change. By: verifier.
- Run: load `security-review`.
- Evidence: its findings.

## check:migration

- When: a D1 schema change. By: implementer, verifier.
- Run: Drizzle schema and migration agree; `pnpm -F @mt/web db:migrate` applies it.
- Evidence: apply output.
