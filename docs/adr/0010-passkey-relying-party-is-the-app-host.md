# A passkey belongs to the exact host of the app

Status: accepted (2026-12-08). Grill: `docs/plans/passkeys.grill.md`.

A **passkey** (`GLOSSARY.md`) is bound to a relying party id, a host name the browser checks on every sign-in. The
API derives it from `BASE_URL`, which is also the web app's origin: the relying party id is the host of `BASE_URL`.
A ceremony is accepted from `BASE_URL`'s origin and from an origin that `TRUSTED_ORIGINS` lists exactly; a wildcard
entry there does not count. This is the plugin's behaviour when its `origin` option is unset. Production uses
`app.money-tracker.online`, staging `staging.money-tracker.online`, local development `localhost`, and a self-hosted
copy its own host. On staging and production `TRUSTED_ORIGINS` is the same single origin as `BASE_URL`. No new
variable is added.

## Why

The relying party id cannot change without making every stored passkey unusable, so the choice is made once. The host
of `BASE_URL` is already the single value every deploy sets and the production deploy checks, so a copy cannot end up
with passkeys for an address it does not serve.

## Considered options

- **Only `BASE_URL`'s origin (the plugin's `origin` option).** Rejected: local development runs each worktree on its
  own port and adds it to `TRUSTED_ORIGINS` while `BASE_URL` stays on the default port, so every passkey ceremony
  there would fail.

- **The registrable domain, `money-tracker.online`.** Rejected: a passkey would also work on staging and on any other
  subdomain, including the marketing site, which is a separate Worker. A self-hosted copy would need the public suffix
  list to find its registrable domain.
- **A separate variable, as upstream (`AUTH_RP_ID`, `AUTH_ORIGIN`).** Rejected: a second value that has to agree with
  `BASE_URL`, and a mismatch shows up only when a passkey fails.

## Consequences

- Passkeys added on staging do not work in production and the other way round.
- Moving the app to another host makes every passkey unusable. Users still sign in, because every user also has a
  password or a Google or GitHub sign-in (passkeys are only added to an existing user account). Keeping passkeys across
  a move would need the old host to keep serving `/.well-known/webauthn` with the new origin listed as related, and
  the app to keep the old host as its relying party id.
