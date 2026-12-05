# Learnings

Active lessons by agent, one line each, in the format and under the decay rule in `.claude/skills/agent-docs/SKILL.md`.
Addressed, covered and stale lessons live in `LEARNINGS-archive.md`; a retro that sees one again moves it back here.

## lead

- `lead/draft-while-fixing` While review fixes are pending on a PR the user may merge, mark it as a draft (`gh pr ready --undo`) and say why in the body; #101 merged early and the gate had gaps until #104. (2026-12-04-staging-batch-101-105)
- `lead/parked-bug-on-path` Fix a known bug only when it is in the frozen AC-n or a proven direct correctness, safety or required-check blocker; proximity to the new UI or copy alone is not scope. Register unrelated findings with evidence and severity. (2026-12-04-staging-batch-113-115)
- `lead/ui-pr-screenshots` A UI PR body carries the ui-critic's final screenshots (light, dark, phone) so the merge-risk check has evidence. (2026-12-04-staging-batch-113-115)

## planner

- `planner/masking-tells` Shaping a masking or privacy feature: list every non-figure tell (status words, colours, progress bars, empty lines, layout height) and get the owner's decision on each before building. (2026-12-03-sidebar)

## implementer

- `implementer/money-masks-figures` Every figure, including a read-only value inside a form, renders through `Money` so Hide amounts masks it; applies to designer too. (2026-12-04-staging-batch-113-115)
- `implementer/api-error-codes` An API error the web branches on carries a machine-readable code; the web never parses English message text. (2026-12-04-staging-batch-113-115)

## tester

- `tester/count-requests-in-process` Count page requests in the test process with Playwright listeners, never from the browser's resource timing buffer (capped at 250 entries). (2026-12-04-staging-batch-93-99)
- `tester/direct-worker-fetch` API tests call the Worker through the direct `worker.fetch` helper in `apps/api/test/helpers.ts`, never `SELF.fetch` (it slows with every call in a file); test `waitUntil` races separately, because the helper waits for them. (2026-12-03-test-speed-and-hydration)
- `tester/no-blind-retry` Never add a retry, longer wait or re-press to make a test pass until you know why the first try failed; write the cause in the handover, and report an app bug instead of hiding it. (2026-12-03-test-speed-and-hydration)
