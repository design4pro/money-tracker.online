# Grill: demo abuse protection

Slug: `demo-abuse-protection`. Branch: `feat/demo-abuse-protection`.
Source: the user's answer "add Turnstile plus limit" to "Should I add Turnstile and a daily limit on demo starts
before release?". Harden `POST /api/demo` before the live demo is public in production.

## Settled by the code and upstream (no question needed)

### How a demo starts today

- The site links to the app's `/demo` page (`apps/site`, shown only when built with `PUBLIC_DEMO_ENABLED=true`, the
  repository variable `SITE_DEMO_ENABLED` in `deploy-production.yml`). `/demo` (`apps/web/src/routes/demo.tsx`)
  redirects a signed-in visitor to the dashboard, otherwise sends `POST /api/demo` once after hydration, with no click,
  and shows a failure card for 404, 429, 503 and anything else (`apps/web/src/lib/demo.ts`, `demoStartFailure`).
- The web Worker forwards `/api/*` to the API Worker over a service binding (`apps/web/src/routes/api/$.ts`), passing
  the browser's request, so `cf-connecting-ip` and `Origin` reach the API as Cloudflare set them on the app host.
- `POST /api/demo` (`apps/api/src/routes/demo.ts`) runs, in order: the kill switch (`DEMO_ENABLED` exactly `true`,
  else 404), the `Origin` allowlist (`TRUSTED_ORIGINS`, else 403), the per-address limiter (`DEMO_LIMITER`, 3 per 60 s,
  approximate and per Cloudflare location, else 429), the cap of live demos (`DEMO_MAX_LIVE`, default 500, else 503
  `demo_capacity`), then the fixture rates, the user, the seeding by the account's `LedgerDO` (ADR-0007).
- The `Origin` check stops a cross-site browser form, not a script: any client can send any `Origin`.
- Signing out removes a demo at once (`packages/auth/src/demo.ts`, `demoGuard`) and frees its place under the cap, so
  the cap bounds live demos but not D1 writes. ADR-0007 states this in its consequences: writes are limited only by the
  per-address limiter and the kill switch. A demo costs about 1,700 ledger rows to create and as many to remove, plus
  index entries.
- One address can also fill the cap of 500 within hours and leave every other visitor with 503.
- Neither `apps/api/wrangler.jsonc` nor `apps/web/wrangler.jsonc` sets `workers_dev` or `preview_urls`, and they were
  never set in history, so both Workers keep wrangler's default `*.workers.dev` host. The API is therefore reachable
  without the web Worker. (`docs/plans/passkeys.grill.md` says these are off in both deploys; the configs do not
  agree.) The production deploy check already accepts `workers_dev` and `preview_urls` (`KNOWN` in
  `deploy-production.yml`).
- The account is on Workers Paid (repo assumption, `docs/research/emdash-site-cms.md`): D1 includes 50M rows written
  per month, about 1.6M a day.
- No Content Security Policy is set by the web app, so Turnstile's script and iframe need no CSP change.

### Release state (found while grilling)

- PR #254 (`chore/live-demo-production`, `DEMO_ENABLED: "true"` for production) was merged into `develop` on
  2026-12-08 17:29 UTC; it is not held. The open release PR #253 (`develop` -> `main`) now carries it, so merging #253
  before this hardening lands turns the unhardened demo on in production.

### Turnstile (Cloudflare docs, Testing and Server-side validation pages)

- Test site keys: `1x00000000000000000000AA` passes (visible), `2x00000000000000000000AB` fails,
  `1x00000000000000000000BB` passes (invisible), `3x00000000000000000000FF` forces an interactive challenge.
- Test secret keys: `1x0000000000000000000000000000000AA` passes, `2x0000000000000000000000000000000AA` fails,
  `3x0000000000000000000000000000000AA` answers "token already spent". Test keys work on any host, `localhost`
  included; test secrets accept only the dummy token `XXXX.DUMMY.TOKEN.XXXX`, and production secrets reject it.
- A successful validation with a test secret returns `hostname: example.com` and no `action` or `cdata`, so checks on
  those fields cannot be exercised with test keys.
- Siteverify takes `secret`, `response`, optional `remoteip` and `idempotency_key`. A token lives 300 s and is single
  use (reuse detection is eventually consistent); an expired or reused one fails with `timeout-or-duplicate`.
- Automated browsers (Playwright) are detected as bots with real keys, so e2e needs the test keys.
- Creating the widget and setting the secret is a human step in the Cloudflare dashboard and `wrangler secret put`.

### Found for round 2

- Staging runs no cron (`env.staging.triggers.crons` is `[]` in `apps/api/wrangler.jsonc`); only production runs the
  daily `scheduled` jobs, among them `sweepExpiredDemos`.
- The Privacy Policy lives in EmDash (ADR-0009). `apps/site/seed/legal/privacy.md` is only the starting content for a
  fresh database; the published text on staging and production is changed by the editor in `/_emdash/admin`. Today it
  says, under "Demo accounts", that the IP address "is used to limit how often demos can be started", and under
  "Cookies and browser storage" lists only the app's own cookies.
- `gh variable list` shows no repository variables, so `SITE_DEMO_ENABLED` is unset and the production site does not
  link to the demo.
- `ApiError` in `apps/web/src/lib/api-client.ts` carries the response's `error` code, so `/demo` can tell two refusals
  with the same status apart. `demoStartFailure` today switches on the status alone, and its 429 copy says "Wait a
  minute", which would be wrong for a daily limit.
- `DEMO_MAX_LIVE` is an optional var with a code default (`maxLiveDemos`); tests set it per test.
- With at most 300 starts a day and a 4 hour lifetime, live demos cannot reach the cap of 500, apart from expired ones
  awaiting removal.

### Found for round 3

- The newest migration in `packages/db/migrations` is `0015_thick_korvac.sql`, so the counter table is `0016`.
- The API already binds `BETTER_AUTH_SECRET` (`apps/api/src/env.ts`), which D16 derives the daily hash key from.
- `DEMO_LIMITER` is keyed today by the raw `cf-connecting-ip` header, or `unknown` when it is missing
  (`apps/api/src/routes/demo.ts`).
- `/demo` already calls the API from the server in `beforeLoad` (`getSessionFn` in `apps/web/src/server/api`), so a
  server-side request for the site key follows an existing pattern.
- CI and both deploy workflows run `cp apps/api/.dev.vars.example apps/api/.dev.vars` before e2e, so the test keys and
  the raised per-address limit in that file reach CI.
- Nothing in the repo uses a `*.workers.dev` host apart from the deploy checks, which only accept the keys (D10).
- `apps/web/e2e/demo.spec.ts` covers each refusal by mocking `POST /api/demo` with `page.route` and its status and
  `error` body; the real limits are not driven end to end.

## Decisions

Round 1, answered "accept all" by the user (Q1 to Q9); Q10 and Q11 (auto-accepted). The round-1 question text, with
its check order, status codes and names, was returned to `matt` and not copied here; the lines below are the accepted
recommendations as relayed. Names and codes that the relay did not carry are settled in round 2.

- D1. PR #253 (release `develop` -> `main`) stays unmerged until this protection is in `develop`.
- D2. Only demo starts are protected; sign-up and sign-in are not.
- D3. `/demo` shows the Turnstile widget; the demo starts by itself once it passes, so most visitors do not click.
- D4. The API checks the token after the existing per-minute limit (`DEMO_LIMITER`). A bad token is refused, and so is
  every start while Turnstile's check is unreachable (fail closed).
- D5. The API holds both Turnstile keys and hands the page the public one (site key).
- D6. If either key is missing, the demo counts as off.
- D7. Test keys for local runs and CI; one real widget for staging and production.
- D8. At most 300 demo starts a day in total.
- D9. At most 10 demo starts a day per IP address, storing only a keyed hash of the address for that day. This needs a
  D1 change (migration).
- D10 (auto-accepted). `workers_dev: false` and `preview_urls: false` on both Workers (API and web), in both
  environments.
- D11 (auto-accepted). The Privacy Policy is updated for Turnstile and the hashed address, citing the Turnstile Privacy
  Addendum (https://www.cloudflare.com/turnstile-privacy-policy/) and not claiming that Turnstile sets no cookies
  (`docs/research/turnstile-privacy.md`).

Round 2. The user was shown plain-language summaries of Q1, Q2, Q5, Q6, Q7 and Q9 and answered "accept all"; Q3, Q4,
Q8, Q10, Q11, Q12, Q13 and Q14 are (auto-accepted). Every recommendation is recorded below as it was asked, with its
names, codes, copy and defaults.

- D12 (Q1). **Counter storage and the atomic check.** One D1 table, `demo_start_count`, with columns `day`,
  `address_hash` and `starts`, and primary key (`day`, `address_hash`). The migration is `0016`, generated from the
  schema in `packages/db`. The day's total is the sum of `starts` for that day. After the token check and the live-demo
  cap, one atomic statement adds 1 for this address, but only if both the address count and the day's total are below
  their limits. If it adds nothing, the start is refused. Separate check-then-write statements are not used, because
  two requests at once could both get past 300. `door: one-way`, `touches: d1`.
- D13 (Q2). **What counts as a demo start.** Each start that passes every check and reaches account creation counts,
  including one whose seeding then fails. Its slot is not given back: a failed start has already written to D1, and
  handing slots back would add a second write path. Glossary: "a request that passed every check and began creating a
  demo account; the daily limits count these" (entry **Demo start** in `GLOSSARY.md`).
- D14 (Q3, auto-accepted). **A day is the UTC calendar day.** The counts start again at 00:00 UTC (01:00 or 02:00 in
  Poland). A rolling 24 hours would need timestamps on every start.
- D15 (Q4, auto-accepted). **An address** is the full address for IPv4 and the /64 prefix for IPv6 (one subscriber
  usually holds a whole /64, so per-/128 counting would barely limit anyone). The per-minute limiter (`DEMO_LIMITER`)
  switches to the same key, so both limits count the same thing.
- D16 (Q5). **The hash key.** The hash is HMAC-SHA-256 of the address, keyed by HMAC(`BETTER_AUTH_SECRET`,
  `"demo-address:" + day`). No new secret: the key changes every day, so the same address cannot be linked across
  days. Rotating the auth secret only resets the day's counts. `touches: auth`.
- D17 (Q6). **Deleting old counts.** Each demo start deletes rows from earlier days in the same batch. The production
  daily cron also deletes them; staging has no cron, so there only the next start does. The privacy text says the
  hash "is deleted after that day, at the latest with the next daily maintenance run".
- D18 (Q7). **Refusal answers and the `/demo` copy.** The API answers as below, and `/demo` maps by error code
  instead of by status. The existing `rate_limited` and `demo_capacity` messages stay as they are.

  | Case                                                     | Status and code                | Message on `/demo`                                                                                     | Retry button                 |
  | -------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------ | ---------------------------- |
  | Missing, invalid, expired or reused token                | 403 `challenge_failed`         | "The security check did not pass. Try again."                                                          | yes, with a fresh widget run |
  | Siteverify unreachable, not 200, or no answer within 5 s | 503 `challenge_unavailable`    | "The security check is not available right now. Try again in a few minutes."                           | yes                          |
  | This address has used up its day                         | 429 `demo_address_daily_limit` | "Your network has started the most demos allowed for today. Try again tomorrow, or create an account." | no                           |
  | The day's total is used up                               | 503 `demo_daily_limit`         | "Today's demos have all been used. Try again tomorrow, or create an account."                          | no                           |

- D19 (Q8, auto-accepted). **Where the keys live and how the page gets the site key.** Both keys are Worker secrets
  of the API, `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`, set per environment with `wrangler secret put`, so the
  code PR does not wait for the widget to exist and D6 keeps the demo off until both are set. `GET /api/demo` returns
  `{ siteKey }`, or 404 while the demo is off or a key is missing. `/demo`'s server-side load asks for it over the
  service binding; on 404 the page shows "not available" straight away, with no widget. `apps/api/.dev.vars.example`
  carries the always-pass test keys, site key `1x00000000000000000000AA` and secret
  `1x0000000000000000000000000000000AA`.
- D20 (Q9). **Widget appearance and failure.** The managed widget with `appearance: "interaction-only"` and
  `language: "en"`, placed inside the existing card; most visitors see only the progress card, and a checkbox appears
  only when Cloudflare asks for one. "Try again" resets the widget to get a new single-use token. If the widget
  reports an error, for example its script is blocked, the failure card says "The security check could not load.
  Check that nothing blocks challenges.cloudflare.com, then try again." and offers Try again and Create an account.
- D21 (Q10, auto-accepted). **The siteverify request.** The API sends `secret`, `response` and `remoteip` (the
  visitor's IP) and checks only `success`. `hostname` and `action` are not checked, because test keys cannot exercise
  those checks; instead the widget's allowed hostnames in the Cloudflare dashboard are limited to the app's production
  and staging hosts.
- D22 (Q11, auto-accepted). **Configurable limits.** Two optional vars, `DEMO_DAILY_LIMIT` (default 300) and
  `DEMO_ADDRESS_DAILY_LIMIT` (default 10), read like `DEMO_MAX_LIVE`. Tests set low values. `.dev.vars.example` raises
  the per-address limit for local use, because repeated local or e2e runs from one address would otherwise hit 10
  starts a day.
- D23 (Q12, auto-accepted). **ADR.** ADR-0011, "A demo start needs a Turnstile pass and fits daily limits", records
  fail-closed Turnstile plus D1 daily counts over the per-minute limiter alone, a Durable Object counter, KV, and
  protecting sign-up too. ADR-0007's consequence about what limits writes points to ADR-0011. `touches: adr-0007`.
- D24 (Q13, auto-accepted). **Privacy text.** This PR changes `apps/site/seed/legal/privacy.md`. Under "Demo
  accounts": starting a demo runs Cloudflare Turnstile; Cloudflare acts as processor for us, and as controller when it
  uses the signals to improve its bot detection; the section links the Turnstile Privacy Addendum, says our API passes
  Cloudflare the visitor's IP address, and says we keep only a keyed hash of the address for that day (with D17's
  retention sentence). Under "Cookies and browser storage": `/demo` loads Cloudflare's check from
  `challenges.cloudflare.com`, which may store data in the browser under Cloudflare's own address; we do not control
  that. The owner pastes the same text into EmDash on staging and production; the repo cannot publish it.
- D25 (Q14, auto-accepted). **Release order.** After this PR is in `develop`, the owner, in order: (1) creates one
  Turnstile widget (managed) for the app's production and staging hosts; (2) puts both keys on the staging and
  production API Workers; (3) checks that a demo starts on staging; (4) publishes the privacy text; (5) merges #253;
  (6) sets `SITE_DEMO_ENABLED=true` only after a demo has started in production. Merging #253 without the keys is safe,
  because D6 keeps the demo off.

### Check order of `POST /api/demo` (from D4, D6, D12, D15)

1. Kill switch: `DEMO_ENABLED` exactly `true` and both Turnstile keys set, else 404.
2. `Origin` allowlist (`TRUSTED_ORIGINS`), else 403.
3. Per-minute limiter (`DEMO_LIMITER`), keyed by the address of D15, else 429 `rate_limited`.
4. Turnstile siteverify (D21), else 403 `challenge_failed` or 503 `challenge_unavailable` (D18).
5. Cap of live demos (`DEMO_MAX_LIVE`), else 503 `demo_capacity`.
6. The atomic conditional upsert of D12 with the deletion of earlier days (D17), else 429 `demo_address_daily_limit`
   or 503 `demo_daily_limit`. This is the last check: from here the request is a **demo start** (D13), and whatever
   follows (fixture rates, the user, the seeding by `LedgerDO`) is part of it.

### Tests (settled from the code, no question needed)

- The daily limits are tested in the API's Vitest suite with low `DEMO_DAILY_LIMIT` and `DEMO_ADDRESS_DAILY_LIMIT`,
  set per test as `DEMO_MAX_LIVE` is, including two concurrent starts at the last slot and the IPv6 /64 grouping.
- E2e runs with the always-pass test keys from `.dev.vars.example` for the happy path, and covers the four new
  refusals of D18 and the widget failure of D20 by mocking `POST /api/demo` with `page.route`, as `demo.spec.ts` does
  today. The 404 from `GET /api/demo` is requested on the server, which `page.route` cannot mock, so it is tested in
  the API suite.

### Left to the spec writer or implementer (not product decisions)

- How the widget is loaded in React (a small wrapper or a package), as long as D20 holds and no CSP change is needed.
- Updating the "Demo mode" row of `docs/cloudflare-port/PARITY.md` to name ADR-0011 once the code lands.
- The `demo` log lines for the new refusals, following the existing `logDemo` lines.

## Rejected options

- Protecting sign-up and sign-in with Turnstile too (D2).
- Letting starts through while Turnstile is unreachable (D4).
- A daily limit without a per-address part, or storing the plain address (D8, D9).
- Separate check-then-write statements for the daily counts: two requests at once could both pass the limit (D12).
- A Durable Object counter or KV for the daily counts (D12, ADR-0011).
- Giving a slot back when seeding fails (D13).
- A rolling 24 hours instead of the UTC day (D14).
- Counting each IPv6 /128 separately (D15).
- A new secret for the address hash (D16).
- Checking `hostname` or `action` in the siteverify answer (D21).
- Mapping `/demo`'s refusals by status alone (D18).

## Shared language

- **Demo start**: in `GLOSSARY.md` under "Demo".
- **Address** (in this plan): the full IPv4 address, or the IPv6 /64 prefix (D15). The user-facing copy says "your
  network" instead (D18).

## Open frontier

Empty. Ready for `spec-writer`.

## Rounds asked

- Round 1 (2026-12-08): Q1 to Q11. Answered 2026-12-08: "accept all"; Q10, Q11 (auto-accepted).
- Round 2 (2026-12-08): Q1 to Q14. Answered 2026-12-08: "accept all" for Q1, Q2, Q5, Q6, Q7, Q9; Q3, Q4, Q8, Q10,
  Q11, Q12, Q13, Q14 (auto-accepted).
