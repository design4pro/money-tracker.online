# Oxlint with lesson rules

## Goal

Phase 1 of the agent-workflow optimization, "never say it twice": add Oxlint to the repo and turn repeated review
lessons into deterministic lint rules, so they fail CI instead of living only in prompts.

## oxlint-lesson-rules: contract

- Request / GitHub issue: this PR-linked spec (lead brief, 2026-12-05).
- Problem and desired outcome: review lessons (`tester/direct-worker-fetch`, `implementer/api-error-codes`) and repo
  rules (money as TEXT decimals through big.js, `legacy/` is read-only) are enforced only by prompts and reviewers.
  After this change `pnpm lint` (root, and CI job `check`) fails when one of them is broken.
- Non-goals: banning `useEffect`; a `Money`-component JSX rule; type-aware linting (tsgolint); fixing the missing-rate
  API/web behaviour; editing `.claude/**`, `CLAUDE.md` or `docs/agents/**` (check-class docs and the LEARNINGS
  `enforce:` field come in a separate improver PR after this merges); any product behaviour change.
- Dependencies / data / security constraints: new dev dependencies only (`oxlint`, `@oxlint/plugins`, both 1.96.0
  exact). No schema, ledger or runtime change. `legacy/moneymatter/` stays untouched (CI `agents` job checks it).
  Never read `.dev.vars` or `.env*`.
- Authorized deploy: develop → staging CI; automatic release PR; main only by Rafał.
- Required check classes / commands: `check:gate` (`pnpm format:check && pnpm typecheck && pnpm test`, reviewers with
  `--force`) plus `pnpm lint`, and reading every changed `.github/workflows` line. No `check:e2e`: no app behaviour
  changes (the `apps/web/src` edits are comments and one unused import). CI still runs the required `e2e` check,
  because `tools/` and `apps/` paths count as app changes in `scripts/ci/app-changed.sh`.

## Acceptance (freeze before implementation)

- AC-1 Root `pnpm lint` runs oxlint over the whole repo with the ignores above; exits 0 on the final head and non-zero
  when a rule fires (shown by a fixture or RuleTester).
  - Proof: `pnpm lint` exit 0 and "0 problems" on the final head; the config test (step 6) lints fixtures with the
    real root config and asserts a non-zero exit and the rule ID per fixture.
- AC-2 CI job `check` runs `pnpm lint`; required check names unchanged.
  - Proof: diff of `.github/workflows/ci.yml` adds one `- run: pnpm lint` step after `pnpm format:check` in job
    `check`; no job id or name changes; CI `check` log shows the step green.
- AC-3 Built-in rule: no imports from `legacy/` in `apps/**` and `packages/**` (current hits: 0).
  - Proof: `no-restricted-imports` pattern in the root config (applies repo-wide, so also `spikes/` and `tools/`);
    config-test fixtures: relative `../legacy/moneymatter/x` import fires, `legacy-utils` package-style name does not.
- AC-4 Built-in rule: `SELF` from `cloudflare:test` is banned in `apps/api/test/**` (lesson `tester/direct-worker-fetch`),
  with an override allowing only the files that intentionally do unauthenticated checks today (`health.test.ts`,
  `api.test.ts` — confirm against `apps/api/test/helpers.ts:11-13`). Message names the `worker.fetch` helper.
  - Confirmed at base: `SELF` is imported only by `apps/api/test/api.test.ts` and `apps/api/test/health.test.ts`;
    `helpers.ts:10-15` says the few unauthenticated checks still use `SELF`. The helper is `fetchWorker` in
    `apps/api/test/helpers.ts`, which calls `worker.fetch`; the message names both.
  - Proof: config-test fixtures in the mirrored layout: `SELF` in `apps/api/test/other.test.ts` fires; `SELF` in
    `apps/api/test/health.test.ts` and `api.test.ts` does not; `env` from `cloudflare:test` does not; a legacy import
    in `health.test.ts` still fires (the override keeps the AC-3 pattern).
- AC-5 Custom rule `mt/money-no-float`: in non-test source files that import `big.js`, ban `parseFloat(...)`,
  `Number(...)` and unary `+` (not `toFixed`, which is Big's API). Message says money is TEXT decimals through big.js.
  Existing legitimate hits (e.g. `apps/web/src` charts.tsx:76,192, recurring-widget.tsx:277 and any non-money ones) get
  a line-level disable comment that states why the value is not money; list each in the findings register.
  - Base hits (prototype run): `charts.tsx:76`, `charts.tsx:192` (two calls on one line), `recurring-widget.tsx:277`,
    `lib/budget-progress.ts:20` (a percent). Findings F-1..F-4.
- AC-6 Custom rule `mt/no-error-text-parsing` (lesson `implementer/api-error-codes`): in `apps/web/src`, flag
  `.message` used as receiver/argument of `includes`/`match`/`test`/`startsWith`/`endsWith`/`RegExp`/`replace`. The one
  existing hit `apps/web/src/**/account-panels.tsx:74` (`missingRateMessage(e.message)`, a known open follow-up from
  docs/agents/retros/2026-12-04-staging-batch-113-115.md) — if the rule cannot see it because the parsing happens inside
  the helper, make the rule catch the helper's body instead; then disable at that one site with a reason and register
  it as a deferred finding (fixing it needs an API error code: out of scope).
  - The parsing happens inside `missingRateMessage` (`apps/web/src/lib/credit-limit.ts:42`, `/…/.exec(message)`), so
    the rule also treats an identifier named `message` as message text and also checks `exec`, `search`, `matchAll`
    and `replaceAll`. One disable at `credit-limit.ts:42` covers both callers (`account-panels.tsx:74`,
    `account-form.tsx:171`). Finding F-5 (deferred). The widened rule also finds `components/route-status.tsx:10`
    (browser network error text, no API involved): disable with reason, finding F-6.
- AC-7 Each custom rule has RuleTester tests with at least two valid and two invalid cases, run by root `pnpm test`
  (so CI `check` runs them).
  - Proof: `tools/oxlint` is a workspace package (`@mt/oxlint-plugin`) with `test: vitest run`; `turbo run test` log
    shows its test files; each rule test is seen failing once before the rule exists.
- AC-8 `tools/oxlint/README.md` (or the chosen plugin dir) maps every rule to its lesson ID from
  `docs/agents/LEARNINGS.md`/`LEARNINGS-archive.md`, and says how to add a rule.
  - Rules without a lesson ID name their source instead ("repo rule, `CLAUDE.md`: money" / "legacy"); the improver PR
    can give them IDs.
- AC-9 Enabling the `correctness` category and the native plugins causes no unrelated code changes: count its hits at
  base; if any, either the fix is mechanical and behaviour-neutral (list them) or the specific rule is turned off with
  the count recorded in findings for a follow-up. Decide per rule and write the decision down.
  - Decisions: table under "AC-9 decisions" below; counts in findings F-7..F-15.

Changes to AC/non-goals require Rafał's decision, recorded here; never silently rewrite them to match the result.

## Non-goals and research decision

Non-goals as in the contract. Known gaps the rules do not catch, by design (recorded so no one assumes coverage):
`import * as t from 'cloudflare:test'` then `t.SELF`; `.map(Number)` (a reference, not a call); Big's own
`.toNumber()`; `parseInt`; `String(e.message).includes(…)`; message text stored under another name (`msg`, `text`).

- Sources / date: lead research, checked 2026-12-05 (oxc.rs linter config, ignore files, JS plugins, writing JS
  plugins); verified by the planner on 2026-12-05 with `oxlint@1.96.0` and `@oxlint/plugins@1.96.0` installed in a
  scratch dir and run against a `git archive` copy of base `5b0fa2b`. Prior art read for ideas only (Factory-AI
  eslint-plugin, cloudflare/oxlint-config); no dependency on them.
- Recommended option (adopted):
  - `oxlint` 1.96.0 pinned exact at the root; `@oxlint/plugins` 1.96.0 exact in the plugin package.
  - Root config **`oxlint.config.mts`** with `defineConfig` from `oxlint`. Deviation from the research's
    `oxlint.config.ts`: the root `package.json` has no `"type"`, so Node prints `MODULE_TYPELESS_PACKAGE_JSON` on every
    run for a `.ts` config; oxlint 1.96.0 also discovers `oxlint.config.mts` (verified), which avoids the warning without
    changing the root module type. Fallback if `.mts` breaks: `oxlint.config.ts` and accept the warning; last resort
    `.oxlintrc.json`.
  - CI Node: `.nvmrc` is `24.22.1` (CI uses `node-version-file: .nvmrc`), engines `>=22.23.4`; both above the 22.18
    type-stripping floor for a TS config and a TS plugin. Local baseline ran on Node 26.13.0.
  - `pnpm lint` = `oxlint --disable-nested-config`. **Needed**: `legacy/moneymatter/packages/{backend,frontend}` carry
    their own `.oxlintrc.json`; oxlint loads nested configs and then lints those dirs despite the root
    `ignorePatterns` (620 legacy problems in the prototype). With the flag: 0 legacy files linted.
  - `ignorePatterns`: `legacy/**`, `**/.astro/**`, `**/routeTree.gen.ts`, `**/dist/**`, `**/node_modules/**`,
    `**/.wrangler/**`, `**/playwright-report/**`, `**/test-results/**`, `**/.turbo/**`. Oxlint also honours
    `.gitignore`. No other tracked generated source found (`git ls-files`: only `apps/web/src/routeTree.gen.ts`).
  - `plugins: ['typescript', 'react', 'vitest', 'oxc']` (replaces the default set, so `unicorn` is off),
    `categories: { correctness: 'error' }`, `options: { denyWarnings: true, reportUnusedDisableDirectives: 'error' }`
    so a stale disable comment fails. No `typeAware`.
  - Custom rules in a local JS plugin written in TypeScript (`tools/oxlint/src/*.ts`, loaded through Node type
    stripping), `createOnce` API, wrapped with `eslintCompatPlugin` (RuleTester requires a `create` method; verified).
    Tests: `RuleTester` from `oxlint/plugins-dev` with `RuleTester.describe/it` set to vitest's (verified passing).
  - Import bans with built-in `no-restricted-imports` (`patterns` for legacy, `paths[].importNames: ['SELF']` for
    `cloudflare:test`; both verified). `oxlint --rules` lists no `no-restricted-syntax` (verified), hence custom rules.
  - Plugin as workspace package `tools/oxlint` (`@mt/oxlint-plugin`), `tools/*` added to `pnpm-workspace.yaml`, so
    root `pnpm test` (turbo) runs its tests and `pnpm typecheck` checks it; lint tooling stays out of `packages/`.
- Assumptions / unknowns: the JS plugin API is alpha and not semver; pinned exact, covered by tests. Lint run time:
  0.3 s for the whole repo with the prototype plugin (native rules alone 0.1 s).
- Alternatives: `.oxlintrc.json` (no types, no shared constants for the repeated legacy pattern); plugin under
  `packages/` (mixes tooling with product packages); a CLI test that writes probe files into `apps/api/test`
  (races with the api vitest run, can leave the tree dirty) — rejected for the mirrored temp layout in step 6.

## Changes

- `package.json` (root): `"lint": "oxlint --disable-nested-config"`; devDependency `oxlint` `1.96.0` (exact).
- `pnpm-workspace.yaml`: add `tools/*`. `pnpm-lock.yaml`: regenerated by `pnpm install`.
- `oxlint.config.mts` (new): config as in the research decision, plus the rules and overrides below. One `legacy`
  pattern constant and one `testFiles` glob list shared by the overrides.
  - Root rules: `no-restricted-imports` (legacy pattern, groups `**/legacy/**` and `legacy/**`, message: read-only
    upstream snapshot, copy the logic out, keep the AGPL notice in `NOTICE.md`); `mt/money-no-float: error`;
    `vitest/valid-expect: ['error', { maxArgs: 2 }]`; the rules turned off per AC-9.
  - Overrides, in this order (later wins, rule options are replaced, not merged):
    1. `files: ['apps/web/src/**']`, `excludeFiles: testFiles` → `mt/no-error-text-parsing: error`.
    2. `files: testFiles` (`**/*.test.*`, `**/*.spec.*`, `**/test/**`, `**/e2e/**`) → `mt/money-no-float: off`.
    3. `files: ['apps/api/test/**']` → `no-restricted-imports` with the legacy pattern **and**
       `paths: [{ name: 'cloudflare:test', importNames: ['SELF'], message }]`. Message: "Call the Worker with
       `fetchWorker` from `./helpers` (a direct `worker.fetch`); `SELF.fetch` slows down with every call in a file.
       Lesson tester/direct-worker-fetch."
    4. `files: ['apps/api/test/health.test.ts', 'apps/api/test/api.test.ts']` → `no-restricted-imports` with the
       legacy pattern only (their unauthenticated checks use `SELF` on purpose, `helpers.ts:10-15`).
    5. `files: ['.claude/**']` → `no-unused-expressions: off` (AC-9, F-15; `.claude/**` is out of scope to edit).
- `tools/oxlint/package.json` (new): `@mt/oxlint-plugin`, private, `"type": "module"`, `AGPL-3.0-only`, scripts
  `test: vitest run`, `typecheck: tsc --noEmit`; devDependencies `oxlint` `1.96.0`, `@oxlint/plugins` `1.96.0`
  (exact), `vitest` `^4.1.0`, `typescript` `^5.6.0`, `@types/node` `^22.0.0` (same ranges as `packages/shared`).
- `tools/oxlint/tsconfig.json` (new): extends `../../tsconfig.base.json`; `allowImportingTsExtensions`, `noEmit`,
  `erasableSyntaxOnly` (Node strips types, so no enums or parameter properties), `types: ['node']`; include `src`,
  `test` and `../../oxlint.config.mts` so the root config is type-checked against `defineConfig`.
- `tools/oxlint/src/index.ts` (new): `export default eslintCompatPlugin({ meta: { name: 'mt' }, rules })`; relative
  imports keep the `.ts` extension (Node type stripping needs it).
- `tools/oxlint/src/money-no-float.ts` (new), `tools/oxlint/src/no-error-text-parsing.ts` (new): the rules, specified
  in "Rule specs" below.
- `tools/oxlint/test/money-no-float.test.ts`, `tools/oxlint/test/no-error-text-parsing.test.ts` (new): RuleTester.
- `tools/oxlint/test/config.test.ts` (new): config wiring test, step 6.
- `tools/oxlint/README.md` (new): rule → lesson map, how to add a rule, how to disable a line.
- `.github/workflows/ci.yml`: job `check`, one new step `- run: pnpm lint` between `pnpm format:check` and
  `pnpm typecheck`. Nothing else in the file changes.
- AC-9 mechanical fixes (behaviour-neutral):
  - `apps/web/src/components/transaction-form.tsx:15`: drop the unused `orderTree` import specifier.
  - `apps/web/e2e/settings-categories-trash.spec.ts:3`: drop the unused `categoryIds` import specifier.
  - `apps/api/test/api.test.ts:2060`: `const euro = await createAccount(…)` → `await createAccount(…)` (the account
    is still created; only the unused binding goes).
- Disable comments (`// oxlint-disable-next-line <rule> -- <why>`; inside the `<Pie>` attribute list a `//` comment
  between attributes is valid, as at `charts.tsx:79`):
  - `apps/web/src/components/charts.tsx:76`, `:192`, `apps/web/src/components/dashboard/recurring-widget.tsx:277`:
    `mt/money-no-float` — the number only sizes chart geometry for Recharts; the figure shown comes from the decimal
    string (`text`, the `Money` labels).
  - `apps/web/src/lib/budget-progress.ts:20`: `mt/money-no-float` — a percent, rounded with big.js first, not money.
  - `apps/web/src/lib/credit-limit.ts:42`: `mt/no-error-text-parsing` — parses the API's 422 text until the API sends a
    code for a missing rate (deferred, F-5).
  - `apps/web/src/components/route-status.tsx:10`: `mt/no-error-text-parsing` — the browser's own network error text
    (fetch `TypeError`), not an API error; no code exists.
  - Comments describe the current code (repo rule), no history.

No shared UI component changes (`components/ui/`, `money.tsx` untouched); no designer pass.

### Rule specs (cases to catch and to ignore, lesson `tester/static-guard-cases`; each is a test case)

`mt/money-no-float` (`meta.type: 'problem'`, one `messageId`, message: "Money is TEXT decimals handled with big.js;
{{what}} turns it into a float. Use Big, or disable this line with a reason if the value is not money."). The rule
collects candidates and reports them in `Program:exit` only when the file has an `ImportDeclaration` from `'big.js'`
(value or type import). Reset state in the `before` hook (`createOnce` reuses the visitor across files).

| Catch (invalid)                                  | Ignore (valid)                                               |
| ------------------------------------------------ | ------------------------------------------------------------ |
| `import Big from 'big.js'; parseFloat(a)`        | `parseFloat(a)` in a file without a big.js import            |
| `import Big from 'big.js'; Number(a)`            | `new Big(a).toFixed(2)`, `new Big(a).toNumber()` (Big's API) |
| `import Big from 'big.js'; Number.parseFloat(a)` | `Number.isFinite(a)`, `Number.MAX_SAFE_INTEGER`              |
| `import Big from 'big.js'; const n = +a`         | binary `a + b`, `i++`, `x += 1`, unary `-a`                  |
| `import type { Big } from 'big.js'; Number(a)`   | `a.map(Number)` (reference; documented gap)                  |
| two hits on one line → two errors                | a test file (`**/*.test.*` etc.): config override, step 6    |

`mt/no-error-text-parsing` (message: "Do not branch on error message text; the API sends a machine-readable code for
this (lesson implementer/api-error-codes). Match on the code, or disable this line with a reason."). Message text = a
non-computed member `.message` (optional chaining included) or an identifier named `message`, seen through
`.toLowerCase()`, `.toUpperCase()`, `.trim()`. Methods: `includes`, `match`, `matchAll`, `test`, `exec`, `search`,
`startsWith`, `endsWith`, `replace`, `replaceAll`; plus `RegExp(…)` / `new RegExp(…)` with message text as argument.
Scope `apps/web/src/**` comes from the config, not the rule.

| Catch (invalid)                            | Ignore (valid)                                      |
| ------------------------------------------ | --------------------------------------------------- |
| `e.message.includes('rate')`               | `setError(e.message)`                               |
| `/no rate/.test(e.message)`                | `e.message ?? 'Something went wrong'`               |
| `/^no (\S+)/.exec(message)`                | `` `Failed: ${e.message}` ``                        |
| `e.message.toLowerCase().startsWith('no')` | `e.code === 'missing_rate'`                         |
| `error?.message.match(/x/)`                | `text.includes('x')`, `name.replace('a', 'b')`      |
| `new RegExp(e.message)`                    | `e['message'].includes('x')` (computed; documented) |
| `['a', 'b'].includes(e.message)`           | `message.length > 0`                                |

## AC-9 decisions

Base `5b0fa2b`, plugins `typescript, react, vitest, oxc`, `correctness: error`, legacy ignored, nested configs off:
212 hits in 10 rules.

| Rule                                  | Hits | Decision                                                                                        | Finding |
| ------------------------------------- | ---: | ----------------------------------------------------------------------------------------------- | ------- |
| `vitest/require-mock-type-parameters` |  167 | off: type args on 167 `vi.fn()` calls in 8 test files, churn, not a bug                         | F-7     |
| `vitest/valid-expect`                 |   18 | keep, `maxArgs: 2`: all 18 are Vitest's valid `expect(value, message)` → 0 hits, no code change | F-8     |
| `react/set-state-in-effect`           |    7 | off: refactors render behaviour; `useEffect` rules are a non-goal                               | F-9     |
| `vitest/require-to-throw-message`     |    6 | off: changes assertions                                                                         | F-10    |
| `vitest/no-conditional-expect`        |    6 | off: restructures tests                                                                         | F-11    |
| `eslint/no-unused-vars`               |    3 | keep; mechanical fix at the 3 sites in "Changes"                                                | F-12    |
| `react/refs`                          |    2 | off: render logic                                                                               | F-13    |
| `react/purity`, `react/globals`       |  1+1 | off: `purity` hits official shadcn source `ui/sidebar.tsx:596`; `globals` a test                | F-14    |
| `eslint/no-unused-expressions`        |    1 | off for `.claude/**` only (`agent-docs.mjs:331`, out of scope); on elsewhere                    | F-15    |

After these decisions plus the disables above, the prototype config reports 0 problems outside the expected 10
(3 unused vars, 5 money, 2 error text), all of which the Changes section resolves.

## Steps

1. Dependencies and workspace (AC-1, AC-7): add `tools/*` to `pnpm-workspace.yaml`; create `tools/oxlint/package.json`
   and `tsconfig.json`; `pnpm add -Dw --save-exact oxlint@1.96.0`;
   `pnpm -F @mt/oxlint-plugin add -D --save-exact oxlint@1.96.0 @oxlint/plugins@1.96.0` and the other devDependencies.
   Check: `pnpm install --frozen-lockfile` passes on the new lockfile. (No `check:fields`: no field shown.)
2. Test first, `mt/money-no-float` (AC-5, AC-7): write `tools/oxlint/test/money-no-float.test.ts` with every row of its
   table (each invalid case asserts the `messageId` and the `{{what}}` data); run `pnpm -F @mt/oxlint-plugin test` and
   see it fail (missing module); write `src/money-no-float.ts`; green.
3. Test first, `mt/no-error-text-parsing` (AC-6, AC-7): same with its table; then the rule; green.
4. `src/index.ts` wraps both with `eslintCompatPlugin`; the tests import rules through the plugin's `rules` map, so the
   wrapper is under test.
5. Root config and script (AC-1, AC-3, AC-4, AC-9): write `oxlint.config.mts`, add `lint`. Run `pnpm lint`; expect
   exactly the 10 base hits listed under AC-9 and nothing from `legacy/`. Anything else: stop and add it to findings
   with a per-rule decision before going on. Confirm no `MODULE_TYPELESS_PACKAGE_JSON` warning on stderr.
6. Config wiring test (AC-1, AC-3, AC-4, AC-5, AC-6 scoping): `tools/oxlint/test/config.test.ts` makes a temp dir
   (`mkdtemp` under `os.tmpdir()`), symlinks (absolute targets) `oxlint.config.mts`, `node_modules` and `tools/oxlint`
   from the repo root, writes fixtures at mirrored paths, runs the oxlint CLI once with `cwd` = temp dir,
   `--disable-nested-config --format=json <fixture paths>`, and asserts per file: rule IDs, and the exit code (1 with
   errors; a separate run on the clean fixtures only exits 0). Removes the temp dir in `afterAll`. Fixtures:
   - fire: `apps/api/test/other.test.ts` (SELF), `apps/web/src/lib/a.ts` (big.js + `Number`), `apps/web/src/lib/b.ts`
     (`e.message.includes`), `packages/x/src/c.ts` (`../../../legacy/moneymatter/x`), `apps/api/test/health.test.ts`
     with a legacy import (override keeps the pattern);
   - clean: `apps/api/test/health.test.ts` and `apps/api/test/api.test.ts` importing `SELF`; `apps/api/test/d.test.ts`
     importing `env` from `cloudflare:test`; `apps/web/test/e.test.ts` (big.js + `Number`, test override);
     `apps/api/src/f.ts` (`e.message.includes`, outside `apps/web/src`); `apps/web/src/lib/g.ts` with a correct
     disable comment.
     Note: oxlint rejects paths with `..` and applies config globs only under the config's directory, hence the
     mirrored layout (verified in the planner's prototype).
7. AC-9 fixes and disables: the 3 mechanical edits and the 6 disable comments from "Changes". `pnpm lint` → 0 problems,
   exit 0. Record the exact output and `time pnpm lint` in the run record.
8. CI (AC-2): add `- run: pnpm lint` after `- run: pnpm format:check` in job `check`.
9. README (AC-8): `tools/oxlint/README.md`: table rule → source (`no-restricted-imports` legacy → repo rule,
   `CLAUDE.md` legacy section; `no-restricted-imports` SELF → `tester/direct-worker-fetch`; `mt/money-no-float` → repo
   rule, `CLAUDE.md` money section; `mt/no-error-text-parsing` → `implementer/api-error-codes`; the case tables follow
   `tester/static-guard-cases`); the AC-9 config choices; how to add a rule (cases table first, RuleTester test seen
   failing, rule file, register in `src/index.ts`, enable in `oxlint.config.mts`, config-test fixture if path-scoped,
   README row); how to disable a line (`// oxlint-disable-next-line <rule> -- <why the value is not money / no code>`;
   unused disables fail the run); the alpha-API note and the exact pin.
10. Gate: `pnpm format` then `pnpm format:check && pnpm lint && pnpm typecheck --force && pnpm test --force`; compare
    test counts with the baseline (plus the new `@mt/oxlint-plugin` tasks: typecheck 9/9, test 8/8).

## Tests

- Unit (vitest, node pool, not the workers pool: the plugin runs in Node): RuleTester suites for both rules, every row
  of the case tables (≥2 valid, ≥2 invalid each; actual: 6+ each).
- Integration: `config.test.ts` (step 6) runs the real CLI with the real root config: fire cases (error path), clean
  cases (happy path), and an empty-ish clean fixture (`export {}`) for the no-op case.
- e2e: none added; no behaviour change. CI `e2e` runs anyway and must stay green.

## Data and money

No schema, migration or ledger change; no amounts move. The new rule guards the existing rule (TEXT decimals through
big.js); the four money-rule disables are display geometry and a percent, never stored or summed.

## Risks

- Alpha JS plugin API (`createOnce`, `before` hook, `eslintCompatPlugin`, `RuleTester` in `oxlint/plugins-dev`) can
  change in any release: pinned exact in both places; the RuleTester and config tests fail on an incompatible bump.
- Nested legacy configs: without `--disable-nested-config`, `pnpm lint` lints `legacy/` (620 problems). The config test
  passes the flag too; README says editors that auto-load nested configs show legacy noise.
- Node type stripping (TS config and plugin): CI Node 24.22.1 ≥ 22.18; `erasableSyntaxOnly` keeps the plugin
  strippable; `.ts` extensions on relative imports. Symptom on breakage: "Failed to load JS plugin" in `pnpm lint`.
- Override order: rule options are replaced per override, so the SELF override must repeat the legacy pattern (the
  config test's `health.test.ts` legacy fixture catches a regression).
- `reportUnusedDisableDirectives: 'error'`: a later fix that removes a flagged line must also remove its disable; the
  error says so.
- Run time: about 0.3 s locally for the whole repo; config test spawns the CLI twice (about 1 s).
- False negatives listed in the non-goals; false positives get a line disable with a reason, never a wider ignore.

## Acceptance

| AC   | Evidence / check                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------------------- |
| AC-1 | `pnpm lint` exit 0 / 0 problems on head (run record); `config.test.ts` non-zero exit and rule IDs                 |
| AC-2 | `ci.yml` diff (one added line in `check`); CI `check` run log with the lint step; job names unchanged             |
| AC-3 | root `no-restricted-imports` pattern; config-test legacy fixtures (fires in `packages/`, `apps/`)                 |
| AC-4 | override 3 and 4; config-test SELF fixtures; message names `fetchWorker` and `worker.fetch`                       |
| AC-5 | RuleTester suite; config-test big.js fixtures; 4 disables with reasons; findings F-1..F-4                         |
| AC-6 | RuleTester suite; config-test scoping fixtures; disables at `credit-limit.ts:42`, `route-status.tsx:10`; F-5, F-6 |
| AC-7 | `turbo run test` log shows `@mt/oxlint-plugin` test files; red-then-green noted in the run record                 |
| AC-8 | `tools/oxlint/README.md` table and how-to                                                                         |
| AC-9 | AC-9 decisions table; base count 212 / 10 rules; F-7..F-15; 3 mechanical fixes listed                             |
