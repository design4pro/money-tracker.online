# demo-abuse-protection: a Turnstile pass and daily limits for every demo start

Branch `feat/demo-abuse-protection` (from `origin/develop`, which already carries PR #254). Decisions:
`docs/plans/demo-abuse-protection.grill.md` (D1 to D25, the check order and the test plan; do not reopen them).
ADR-0011. Terms: `GLOSSARY.md` "Demo" (**Demo start**). Turnstile facts and test keys:
`docs/research/turnstile-privacy.md`. ADR-0007 and the glossary entry already point to ADR-0011.

## Goal

A visitor who opens `/demo` sees the usual progress card; Cloudflare Turnstile runs inside it (a checkbox only when
Cloudflare asks for one) and the demo then starts by itself. A script without a Turnstile pass cannot start a demo, an
outage of Turnstile turns starts off (fail closed), and no more than 10 demo starts per address and 300 in total happen
per UTC day, so one network can no longer fill the cap of live demos or write millions of ledger rows. Each refusal
has its own message on `/demo` (D18). Both `*.workers.dev` hosts are off, so the checks cannot be skipped. Until both
Turnstile keys are set on an API Worker, its demo stays off (404), so this PR and release PR #253 can merge before the
widget exists.

## Steps (one commit each)

1. **`workers.dev` off (D10).** `"workers_dev": false, "preview_urls": false` at the top level and in `env.staging` of
   `apps/api/wrangler.jsonc` and `apps/web/wrangler.jsonc`. The production deploy check already accepts both keys.
2. **Counter table (D12).** `packages/db/src/schema/demo.ts` (exported from `schema/index.ts`): `demo_start_count`
   with `day` text (`YYYY-MM-DD`, UTC), `address_hash` text, `starts` integer not null, primary key (`day`,
   `address_hash`). `pnpm -F @mt/db generate` makes `packages/db/migrations/0016_*.sql`. Not part of user data,
   backups or `deleteUserData`.
3. **Turnstile on the API (D4 to D6, D19, D21).** `apps/api/src/env.ts` and `apps/api/test/env.d.ts`: optional
   `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`. `demoEnabled` (`apps/api/src/lib/demo.ts`) also needs both keys, so
   `/api/auth-features` reports the demo off with them. New `apps/api/src/lib/turnstile.ts`:
   `verifyTurnstile({ secret, token, remoteip })` POSTs `secret`, `response`, `remoteip` to
   `https://challenges.cloudflare.com/turnstile/v0/siteverify` with `AbortSignal.timeout(5000)` and answers
   `'passed'`, `'failed'` (a 200 whose `success` is not `true`) or `'unavailable'` (network error, timeout, non-200,
   unreadable body). Only `success` is read. `apps/api/src/routes/demo.ts`: `GET /demo` answers `{ siteKey }` or 404
   `not_found`; `POST /demo` reads `{ token }` from a JSON body (a missing or malformed body is a missing token: 403
   `challenge_failed`, never a 400) and runs check 4 of the grill's order after the limiter: 403 `challenge_failed` or
   503 `challenge_unavailable`. `remoteip` is the raw `cf-connecting-ip`. `logDemo` gains the refusal events, without
   the address. `apps/api/.dev.vars.example`: the always-pass test keys of D19, with a comment that they are test keys.
4. **Daily limits (D8, D9, D12 to D17, D22).** New `apps/api/src/lib/demo-limits.ts`:
   - `demoAddressKey(ip)`: IPv4 as is; IPv6 expanded and cut to its /64 (`2001:db8:1:2::/64`), an IPv4-mapped IPv6
     treated as IPv4; a missing header stays `unknown`. The route keys `DEMO_LIMITER` by it too (D15).
   - `addressHash(secret, day, key)`: hex HMAC-SHA-256 of the key, keyed by the raw HMAC-SHA-256 of
     `"demo-address:" + day` under `BETTER_AUTH_SECRET` (Web Crypto, D16).
   - `dailyLimit(env)` and `addressDailyLimit(env)`: `DEMO_DAILY_LIMIT` (300) and `DEMO_ADDRESS_DAILY_LIMIT` (10),
     read like `maxLiveDemos`; both added to `env.ts` and `env.d.ts`.
   - `recordDemoStart(env, ip, now)`: one `env.DB.batch` of (a) `DELETE FROM demo_start_count WHERE day < ?day` and
     (b) one conditional upsert, `INSERT ... SELECT ?day, ?hash, 1 WHERE <sum of the day's starts> < ?daily AND
     <this address's starts, 0 if none> < ?perAddress ON CONFLICT (day, address_hash) DO UPDATE SET starts =
     starts + 1 RETURNING starts`. No row returned means refused; a follow-up read of the address's count tells
     `'address_limit'` (count at its limit, 429 `demo_address_daily_limit`) from `'daily_limit'` (503
     `demo_daily_limit`). No check-then-write in separate statements.
   - `deleteEarlierDemoStartCounts(env, now)`: the same delete, as a new `job(...)` in `scheduled`
     (`apps/api/src/index.ts`).

   The route calls `recordDemoStart` after the live-demo cap and before `ensureSampleRates` (check 6); from there on
   the request is a demo start and a failed seeding keeps its slot (D13). `.dev.vars.example` sets
   `DEMO_ADDRESS_DAILY_LIMIT` to 1000 for local and e2e runs.

5. **`/demo` with the widget (D3, D18, D20).** `apps/web/src/server/api.ts`: `getDemoSiteKeyFn` (`GET /api/demo`,
   `null` unless 200). `/demo`'s `loader` (after the existing signed-in redirect) reads it; `null` shows the 404 card
   at once, with no widget. New `apps/web/src/components/turnstile.tsx`, a small wrapper with no new dependency: loads
   `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` once, calls `turnstile.render` with
   `sitekey`, `appearance: 'interaction-only'`, `language: 'en'`, `callback`, `'error-callback'` (returns `true`),
   `'expired-callback'`, `'before-interactive-callback'` and `'after-interactive-callback'`, exposes `reset()`, and
   reports a script that fails to load as an error. Each run (the first render, or `reset()`) has 30 s, script load
   included, to answer with a token or an error; otherwise it is reported as the widget error (D20). The deadline is
   paused during an interactive challenge, and a challenge that closes without an answer starts a new 30 s. A script
   that arrives after the deadline is used by the next run. The widget sits inside the progress card. A token sends
   `POST /api/demo` with `{ token }`, once per token (keep the double-effect guard); "Try again" clears the failure and
   resets the widget for a new token. `demoStartFailure`
   (`apps/web/src/lib/demo.ts`) takes `{ status, code }` and maps by code: `not_found`, `rate_limited`,
   `demo_capacity` keep today's copy; the four new codes and the widget error get D18's and D20's copy and retry
   flags; anything else, or no answer, keeps the generic "could not be started" with retry.
6. **Privacy text (D11, D24, D17).** `apps/site/seed/legal/privacy.md`, "Demo accounts" and "Cookies and browser
   storage", with every point of D24 and D17's retention sentence; link the Turnstile Privacy Addendum and do not
   claim Turnstile sets no cookies. Add the `site-content` label to the PR so the release PR lists the EmDash update.
7. **Docs.** `docs/cloudflare-port/PARITY.md` "Demo mode" row: names ADR-0011, Turnstile and the daily limits.
   `README.md`, next to the demo paragraph: the two API secrets, that a missing key keeps the demo off, the two limit
   vars, and how to run the wizard of step 8.
8. **Owner wizard.** Yes, a wizard is part of the work: `scripts/demo-turnstile-wizard.sh`, built from
   `.agents/skills/wizard/template.sh` like `scripts/site-emdash-wizard.sh`, committed and linked from `README.md`. It
   saves no value to a file. Stages in D25's order: (1) create one managed widget with the hostnames
   `app.money-tracker.online` and `staging.money-tracker.online`, then read the site key and the secret (hidden
   entry); (2) `wrangler secret put` both keys on `money-tracker-api-staging` (`--env staging`) and
   `money-tracker-api`, a confirm before each; (3) open `https://staging.money-tracker.online/demo` and confirm a demo
   started; (4) open EmDash on staging and production and paste the new privacy sections from the seed file; (5)
   open PR #253 for the owner to merge (the wizard never merges); (6) only after a confirmed production demo, set the
   repository variable `SITE_DEMO_ENABLED=true` and run the production deploy again. The implementer runs `bash -n`
   and `shellcheck` on it and never runs it.

## Owner steps after the merge into `develop` (D25; not implementer work)

Run by the owner, with the wizard of step 8: create the Turnstile widget, put both keys on the staging and production
API Workers, check a demo on staging, publish the privacy text in EmDash (staging and production), merge release PR
#253, then set `SITE_DEMO_ENABLED=true` once a demo has started in production. Merging #253 without the keys is safe:
D6 keeps the demo off.

## Tests

Seams: `POST`/`GET /api/demo` through `worker.fetch` in `apps/api/test/demo.test.ts` (the `startDemo` helper gains
the test keys and `{ token: 'XXXX.DUMMY.TOKEN.XXXX' }`; siteverify is stubbed with `vi.spyOn(globalThis, 'fetch')`,
passing other URLs through, so no test calls Cloudflare); `recordDemoStart` with an explicit `now` for day changes;
`demoStartFailure` in `apps/web/test/demo.test.ts`; `/demo` in `apps/web/e2e/demo.spec.ts`.

1. Config only; checked by the deploy check and `pnpm typecheck`.
2. Covered by step 4's tests (migrations apply in the API suite).
3. 404 on GET and POST when either key is missing; GET answers the site key; the form body sent to siteverify carries
   `secret`, `response`, `remoteip`; missing token, `success: false` -> 403 `challenge_failed`; non-200, network error,
   a stub that never answers (5 s timeout) -> 503 `challenge_unavailable`; a refused token creates no user; the
   limiter still answers 429 before siteverify is called.
4. With low limits per test: the address's 2nd start at limit 1 -> 429, another address at the daily limit -> 503;
   two concurrent starts at the last slot -> one 200 and one refusal; two addresses in one IPv6 /64 share a count, two
   /64s do not; the table holds no plain address; a failed seeding keeps its slot; earlier days' rows go on the next
   start and by `deleteEarlierDemoStartCounts`; a new `now` day starts a fresh count with a different hash; limit
   vars fall back to the defaults when unset or invalid.
5. Unit: every code of D18 and D20, the old codes, an unknown code and no answer. E2e: the happy path and sign-out
   test run with the test keys from `.dev.vars.example` (needs `challenges.cloudflare.com` reachable); the existing
   refusal loop moves to the real codes and adds the four new ones by `page.route` on `POST /api/demo`, checking copy
   and the retry button; "Try again" after `challenge_failed` sends a second POST; aborting
   `https://challenges.cloudflare.com/**` shows D20's card; axe passes on the progress card with the widget. The 404
   from `GET /api/demo` is covered in the API suite only.
6. to 8. Docs and script; `pnpm format:check`, `bash -n`, `shellcheck`.

Before the PR: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and `pnpm -F @mt/web e2e` on a port
from the `dev-port` skill.
