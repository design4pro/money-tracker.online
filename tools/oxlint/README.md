# @mt/oxlint-plugin

Project lint rules for Oxlint. `pnpm lint` (root) runs `oxlint --disable-nested-config` with `oxlint.config.mts`; CI job
`check` runs it after `pnpm format:check`. The rules turn repeated review lessons into failures, so they stop living
only in prompts.

## Rules

The Source column names the repo rule or the review lesson behind each rule. IDs such as `tester/direct-worker-fetch`
are labels that the lint messages repeat.

| Rule                                                          | Where                                                      | Source                                                                                            |
| ------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `no-restricted-imports`, pattern `**/legacy/**`, `legacy/**`  | whole repo                                                 | repo rule, `CLAUDE.md` legacy section: `legacy/moneymatter/` is read-only                         |
| `no-restricted-imports`, `SELF` from `cloudflare:test`        | `apps/api/test/**`, except `health.test.ts`, `api.test.ts` | `tester/direct-worker-fetch`: call the Worker through `fetchWorker` in `apps/api/test/helpers.ts` |
| `mt/money-no-float` (`src/money-no-float.ts`)                 | files that import `big.js`, not tests                      | repo rule, `CLAUDE.md` money section: TEXT decimals handled with big.js                           |
| `mt/no-error-text-parsing` (`src/no-error-text-parsing.ts`)   | `apps/web/src/**`, not tests                               | `implementer/api-error-codes`                                                                     |
| `mt/router-invalidate-sync` (`src/router-invalidate-sync.ts`) | `apps/web/src/**`, not tests                               | `await router.invalidate()` returned before fresh data on the transactions page                   |
| `mt/do-alarm-run-checked` (`src/do-alarm-run-checked.ts`)     | `apps/api/test/**`                                         | #219 / PR #250                                                                                    |
| `mt/effect-load-cleanup` (`src/effect-load-cleanup.ts`)       | `apps/web/src/**`, not tests                               | `CODING_STANDARDS.md`, Loads in effects: an out-of-date answer was applied to the page            |

The case tables of the custom rules (what to catch, what to ignore) are the RuleTester suites in `test/`, following
`tester/static-guard-cases`. Known gaps, by design: `import * as t from 'cloudflare:test'` then `t.SELF`; `.map(Number)`;
Big's own `.toNumber()`; `parseInt`; `router.invalidate(options)` with a variable, `router['invalidate']()` and a router under another name; `runDurableObjectAlarm` imported under another name or reached through a namespace, and its answer dropped by `.then()`, `&&` or `Promise.all`; an effect that calls a loading function declared outside it, whose cleanup does not guard the load or is returned on another path only, whose setter comes from a prop, context or a custom hook, or that sets state in a loop above the `await`; `String(e.message).includes(…)`; message text stored under another name. `no-error-text-parsing` also flags `===`/`!==`/`==`/`!=` against `.message` and `switch (e.message)`, except against `null`/`undefined`; `money-no-float` also sees `globalThis`/`window`/`self` calls, `new Number()`, and big.js loaded by `require`, `import()` or `import =`.

## Config choices

- `categories: { correctness: 'error' }` with the `typescript`, `react`, `vitest` and `oxc` plugins; no type-aware rules.
- `denyWarnings` and `reportUnusedDisableDirectives: 'error'`: a stale disable comment fails the run.
- `--disable-nested-config` is needed: `legacy/moneymatter/packages/*` carry their own `.oxlintrc.json`, which oxlint would
  load and lint despite `ignorePatterns`. Editors that load nested configs show legacy noise.
- Correctness rules that hit existing code in bulk are off, with counts in `docs/plans/oxlint-lesson-rules.findings.md`:
  `vitest/require-mock-type-parameters`, `vitest/require-to-throw-message`, `vitest/no-conditional-expect`,
  `react/set-state-in-effect`, `react/refs`, `react/purity`, `react/globals`; `no-unused-expressions` is off for
  `.claude/**` only. `vitest/valid-expect` runs with `maxArgs: 2` because `expect(value, message)` is valid in Vitest.
- Rule options are replaced, not merged, per override: the `SELF` override repeats the legacy pattern.

## Disable a line

```ts
// oxlint-disable-next-line mt/money-no-float -- a percent rounded with big.js first, not money
```

State why the value is not money (or why no API error code exists). Never widen `ignorePatterns` for a false positive.
A disable that no longer matches a problem fails the run: remove it with the code it covered.

## Add a rule

1. Write the cases to catch and to ignore first (a table in the plan or PR), each one a test case.
2. Add `test/<rule>.test.ts` (RuleTester from `oxlint/plugins-dev`, as in the existing tests) and see it fail.
3. Write `src/<rule>.ts` with `createOnce` and register it in `src/index.ts`. Relative imports keep the `.ts` extension
   and the code stays erasable TypeScript (no enums or parameter properties): Node strips the types when oxlint loads the plugin.
4. Enable it in `oxlint.config.mts`, scoped with `overrides` if it is path-specific, and add a fixture to
   `test/config.test.ts` for the scope (fires where it should, stays quiet where it should not).
5. Add its row to the table above with its source, then run `pnpm lint` and fix or disable every hit with a reason.

## Version

The JS plugin API is alpha and not semver. `oxlint` and `@oxlint/plugins` are pinned to the same exact version; a bump
runs the RuleTester and config tests first. A failure to load the plugin shows as "Failed to load JS plugin".
