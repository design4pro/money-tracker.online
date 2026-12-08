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

## Rejected options

- Protecting sign-up and sign-in with Turnstile too (D2).
- Letting starts through while Turnstile is unreachable (D4).
- A daily limit without a per-address part, or storing the plain address (D8, D9).

## Shared language (proposed, not yet in GLOSSARY.md)

- **Demo start**: what the daily limits count. Round 2 Q2 settles whether a start whose seeding fails counts; the term
  goes into `GLOSSARY.md` once it does.

## Open frontier

Round 2 (asked): Q1 counter storage and atomic check, Q2 what counts as a demo start, Q3 which day, Q4 which address,
Q5 hash key, Q6 deleting old counters, Q7 refusals and `/demo` copy, Q8 how the page gets the site key and where the
keys live, Q9 widget appearance and failure, Q10 siteverify request, Q11 configurable limits, Q12 ADR, Q13 privacy
text and who publishes it, Q14 release order.

Waiting on round 2: the glossary entry for a demo start (needs Q2, Q3), the privacy text's retention sentence for the
hash (needs Q6), the e2e plan for the daily limits (needs Q11).

## Rounds asked

- Round 1 (2026-12-08): Q1 to Q11. Answered 2026-12-08: "accept all"; Q10, Q11 (auto-accepted).
- Round 2 (2026-12-08): Q1 to Q14.
