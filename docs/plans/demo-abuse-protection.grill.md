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

## Decisions

None yet.

## Rejected options

None yet.

## Shared language (proposed, not yet in GLOSSARY.md)

- **Demo start**: one successful `POST /api/demo`, the event a daily limit would count. Candidate glossary term once
  the limit is settled.

## Open frontier

Round 1 (asked): Q1 release hold, Q2 scope, Q3 widget on `/demo`, Q4 order and failure of the check, Q5 site key
source, Q6 missing keys, Q7 keys per environment, Q8 global daily limit, Q9 per-address daily limit, Q10 workers.dev,
Q11 privacy policy.

Waiting on round 1: the counter's storage and its migration (needs Q8, Q9), the error codes and copy of `/demo` for a
failed challenge and a reached daily limit (needs Q3, Q8, Q9), whether ADR-0007's consequences are amended or a new ADR
is written (needs Q8, Q9), the glossary term for a demo start (needs Q8).

Outside facts needed (`scout`): what Turnstile collects, whether it stores anything in the visitor's browser outside
pre-clearance mode, how long Cloudflare keeps it, and which Cloudflare page the privacy policy should cite (Q11).

## Rounds asked

- Round 1 (2026-12-08): Q1 to Q11.
