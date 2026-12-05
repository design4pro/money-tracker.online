# agents-decisions-first: findings register

| ID  | Finding / failure scenario                                                                                            | Evidence + SHA / base status                               | Severity | AC or direct dependency | Decision + rationale / follow-up                                                |
| --- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------- | ----------------------- | ------------------------------------------------------------------------------- |
| F-1 | `pnpm install` warns that `pnpm.onlyBuiltDependencies` in `package.json` is ignored; build-script allowlist may lapse | install log on `4ce13cd`; pre-existing (same WARN in #133) | nit      | unrelated               | defer: root `package.json` is outside the improver paths; implementer follow-up |

Severity alone never widens scope. Unrelated = defer with evidence, not automatic implementation.
A red required check blocks merge even when deferred. Fix only a proven minimal blocker; otherwise record options.
