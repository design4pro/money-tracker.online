# <slug>: findings register

| ID  | Finding / failure scenario | Evidence + SHA / base status                           | Severity          | AC or direct dependency                                            | Decision + rationale / follow-up |
| --- | -------------------------- | ------------------------------------------------------ | ----------------- | ------------------------------------------------------------------ | -------------------------------- |
| F-1 | <concrete failure>         | <log/line/screenshot; regression/pre-existing/unknown> | blocker/major/nit | AC-n or correctness/safety/required-check dependency, or unrelated | fix / defer / block; why         |

Severity alone never widens scope. Unrelated = defer with evidence, not automatic implementation.
A red required check blocks merge even when deferred. Fix only a proven minimal blocker; otherwise record options.
