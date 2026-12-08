# A demo account's expiry shares the LedgerDO alarm with the base currency revalue

Status: accepted (2026-12-06). Extends ADR-0004. Spec: issue #166, plan: `docs/plans/site-landing.md`.

`POST /api/demo` creates a **demo account** (`GLOSSARY.md`) filled with **sample data** and signs the visitor in. The
account's own `LedgerDO` removes it 4 hours later. A Durable Object has one alarm, and ADR-0004 already uses it to
drive a base currency change, so the alarm becomes a scheduler.

- The object stores the expiry under its own key (`demo`, `{ expiresAt }`), next to the change record. The record goes
  first and the alarm is set in the same task as the seeding (`LedgerDO.startDemo`), so a reset after it still removes
  a demo whose seeding never finished.
- Every alarm write goes through one function that sets the alarm to the earlier of the next revalue run and the
  expiry, and deletes it when neither is set. A revalue never pushes an expiry later, and a finished, failed or dropped
  revalue leaves the alarm on the expiry instead of deleting it.
- `alarm()` removes an expired demo first, then continues the revalue. The check also runs between the accounts of one
  run, so an expiry that falls due during a run waits for one account at most. An alarm that fires before the expiry
  puts itself back on it.
- Removal is the path of `deleteAccount`: the user's D1 rows (sessions and linked logins cascade), then the object's
  alarm and storage, which drops a running revalue with it. It writes one `demo` log line, `removed`, with the user id.
- The flag is `user.demo_expires_at`, nullable, a Better Auth additional field with `input: false` so no request can
  set it. A demo plugin in `packages/auth` writes it: its one endpoint is `SERVER_ONLY`, so Better Auth's router never
  mounts it, and only `POST /api/demo` calls it through `auth.api`. The plugin creates the user and a session that
  ends at the expiry, and sets the cookie with Better Auth's own helper. The expiry is an indexed column because the
  cap on live demos and the sweep read it.
- A refresh of the session by Better Auth extends the session row past the expiry. It does no harm: the removal
  deletes the row with the user.
- The sample ledger is priced with stored exchange rates, which a deployed database holds only from the day the daily
  cron first ran. Before each start the route adds fixture quotes (provider `sample`) for the days before the oldest
  stored quote of a pair, and never replaces a stored quote. The quotes live in the shared `exchange_rates` table, so
  every rate lookup (`findRate`, `rateTable`, and the converters built on them) leaves provider `sample` out unless the
  caller asks for it: the converters ask only for a user whose `demo_expires_at` is set, and the sample seeding asks
  explicitly. A real user's backdated write, import or revalue before the oldest real quote still fails with
  `no exchange rate ... send refAmount`. The local seeding route (`POST /api/dev/sample-data`) seeds a normal user, so
  it stores its quotes under provider `dev-sample`, which lookups do not leave out, and replaces only quotes that
  provider stored before.
- A failed removal puts the alarm back 30 seconds later (`DEMO_REMOVAL_RETRY_MS`), so the next alarm retries it.

## Why

One alarm per object is the platform's limit, and the demo's expiry is the same kind of work as the revalue (a
deferred task of one user's object that must survive a reset). The alternatives each add a second place that has to
agree with the object about the user's state.

## Considered options

- **A `scheduled` sweep alone.** Rejected as the only removal: the cron runs daily, so a demo would live up to a day.
  It stays as the backstop for a lost alarm.
- **A second Durable Object or a Queue message with a delay.** Rejected: a second writer for the account's lifetime,
  and a message that outlives a removal done another way (sign out).
- **Anonymous users from Better Auth's `anonymous` plugin.** Rejected: its sign-in endpoint is public, so the cap, the
  rate limit and the kill switch of `POST /api/demo` could be skipped by calling it directly.

## Consequences

- Every demo costs about 1,700 ledger rows to create and as many to remove, plus their index entries. The cap of 500
  live demos bounds the live demos, their stored rows and the deletion backlog, not the D1 writes: signing out removes a
  demo and frees its place under the cap. ADR-0011 bounds the writes: each start needs a Turnstile pass and fits a
  daily limit per address and in total, after the per-address limiter (3 starts per 60 s, approximate and counted
  separately in each Cloudflare location) and the kill switch (`DEMO_ENABLED`).
- The seeding runs 15 D1 calls from the object, one of them the whole restore as one batch, which D1 counts as one query
  against its per-invocation limit regardless of its 400 statements.
- Whatever later adds a ledger table must be removed by `deleteUserData`, as for any account deletion.
