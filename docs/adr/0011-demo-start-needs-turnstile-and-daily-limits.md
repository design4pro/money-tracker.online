# A demo start needs a Turnstile pass and fits daily limits

Status: accepted (2026-12-08). Extends ADR-0007. Grill: `docs/plans/demo-abuse-protection.grill.md`.

A **demo start** (`GLOSSARY.md`) writes about 1,700 ledger rows and, once the demo is removed, deletes as many.
Signing out removes a demo at once, so the cap of live demos (ADR-0007) does not bound these writes. `POST /api/demo`
therefore needs a Cloudflare Turnstile pass and fits two daily limits: at most `DEMO_ADDRESS_DAILY_LIMIT` (default 10)
starts per address and `DEMO_DAILY_LIMIT` (default 300) in total per UTC calendar day.

- **Order of checks:** kill switch (`DEMO_ENABLED` and both Turnstile keys), `Origin`, the per-minute limiter
  (`DEMO_LIMITER`), Turnstile siteverify, the cap of live demos, then the daily counts. Passing the daily counts is the
  start: a start whose seeding then fails keeps its slot.
- **Turnstile fails closed:** a missing, invalid, expired or reused token is refused with 403 `challenge_failed`, and
  a siteverify that is unreachable, not 200 or slower than 5 s with 503 `challenge_unavailable`. The API sends
  `secret`, `response` and `remoteip` and checks only `success`; the widget's allowed hostnames in the Cloudflare
  dashboard stand in for a `hostname` check, which test keys cannot exercise. Both keys are API secrets
  (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`); the page gets the site key from `GET /api/demo`, and a missing key
  turns the demo off.
- **The page does not wait for ever:** each run of the widget has 30 s, loading its script included, to give a token
  or an error; otherwise `/demo` says the security check could not load and offers "Try again". The deadline is paused
  during an interactive challenge, which the visitor may take as long as they need to solve, and a challenge that
  closes without an answer starts a new 30 s.
- **Daily counts live in D1:** the table `demo_start_count` (`day`, `address_hash`, `starts`; primary key `day`,
  `address_hash`). One atomic conditional upsert adds 1 only while both the address's count and the day's sum are
  below their limits; when it adds nothing the start is refused with 429 `demo_address_daily_limit` or 503
  `demo_daily_limit`. The same batch deletes the rows of earlier days, and the production daily cron deletes them too.
- **The address is never stored:** an address is the full IPv4 address or the IPv6 /64 prefix, and the per-minute
  limiter uses the same key. The table holds HMAC-SHA-256 of it, keyed by HMAC(`BETTER_AUTH_SECRET`,
  `"demo-address:" + day`), so the key changes every day and one address cannot be linked across days.

## Why

The per-minute limiter is approximate and counted separately in each Cloudflare location, so on its own it lets one
address start thousands of demos a day and fill the cap of live demos for everyone else. Turnstile stops scripts that
can send any `Origin`; the daily limits bound the D1 writes even when the check is passed by a person or a solver. Both
`*.workers.dev` hosts are turned off, so the checks cannot be skipped by calling the API Worker directly.

## Considered options

- **The per-minute limiter alone.** Rejected: it does not bound a day's writes, and it counts per location.
- **A Durable Object counter.** Rejected: a new object class and binding for a count that one D1 statement keeps
  atomic.
- **KV.** Rejected: its writes are eventually consistent, so concurrent starts could pass a hard limit.
- **Turnstile on sign-up and sign-in too.** Rejected: only a demo start writes a sample ledger, and the scope was kept
  to it.
- **Letting starts through while siteverify is unreachable.** Rejected: an outage of the check would reopen the abuse
  it guards against; the demo is unavailable instead.
- **Separate check and write statements, a rolling 24 hours, or a new secret for the hash.** Rejected: two concurrent
  requests could both pass the last slot; a rolling window needs a timestamp per start; a key derived from the auth
  secret per day needs nothing new to set.

## Consequences

- The Privacy Policy names Turnstile, cites the Turnstile Privacy Addendum, and says the keyed hash is deleted after
  its day, at the latest with the next daily maintenance run. The policy lives in EmDash (ADR-0009), so the owner
  publishes the text on staging and production.
- Staging runs no cron, so there earlier days' rows are deleted only by the next start.
- Rotating `BETTER_AUTH_SECRET` resets the current day's counts.
- Playwright is detected as a bot with real keys, so local runs and CI use Cloudflare's always-pass test keys from
  `apps/api/.dev.vars.example`, which also raises the per-address limit.
- A visitor whose network blocks `challenges.cloudflare.com` cannot start a demo.
