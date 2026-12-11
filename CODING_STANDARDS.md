# Coding standards

Judgement rules that `reviewer` enforces on the Standards axis. Each comes from a real miss.

## Outside dependencies

Every wait on something outside our Workers (a third-party API, script, widget or iframe, on the server or in the browser) ends. The plan names its timeout and what the user sees when it runs out, next to its success and refusal states. Tests cover three answers: refused, failed fast (abort), and hang (never answers: a stub that never resolves, or `page.clock` past the timeout). Time the user spends on an interactive challenge pauses the clock.

## E2e and third parties

A test that is not about the third party uses a local stand-in (`fakeTurnstile` in `apps/web/e2e/demo.spec.ts`). A test that reaches the real service gives each wait on it an explicit timeout, sized from CI trace timings with room to spare.

CI repeats each changed web spec (`--repeat-each=5`), so a test that spends a product rate limit runs in the first repetition only (`real demo starts` in `demo.spec.ts`).

## Loads in effects

An effect that awaits a load and sets state ignores the answer after its cleanup: a stale flag or an `AbortController` (`recurring-suggestions.tsx`). Otherwise an out-of-date answer, for inputs that have since changed, overwrites the current one. Lint checks loads written inside the effect (`mt/effect-load-cleanup`); a loading function that the effect shares with event handlers is left to review, and shows only the answer to its latest call (`load` in `occurrences-dialog.tsx`).
