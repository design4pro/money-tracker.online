# Grill: passkeys

Slug: `passkeys`. Branch: `feat/passkeys`.
Source: `docs/plans/moneymatter-gap-roadmap.md` Phase 4 (P2), `docs/cloudflare-port/PARITY.md` section 1 ("Passkeys |
Missing | P2 / S | Better Auth plugin").

## Settled by the code and upstream (no question needed)

### How sign-in works today

- `packages/auth/src/auth.ts` builds Better Auth `^1.7.29` per request on D1 through the Drizzle adapter: email and
  password (scrypt), optional Google and GitHub (only when their keys are set), the `demo` plugin and the demo guard.
  `authFeatures()` tells the sign-in screen what to offer (`GET /api/auth-features`).
- Email verification is on exactly when a mail sender is configured (`requireEmailVerification: Boolean(email)`), and
  password reset works then too. Without mail, sign-up needs no verification.
- `apps/web` talks to `/api/auth/*` on its own origin (`lib/auth-client.ts`, `createAuthClient()` with no plugins);
  the server route forwards it to the API Worker. Sign-in and sign-up are one screen, `routes/login.tsx` with
  `components/login-form.tsx`.
- There is no page about the user's own sign-in today: no password change, no session list, no linking or unlinking
  of Google or GitHub. Settings has General, Categories, Tags, Payees, Import and export
  (`lib/navigation.ts` `SETTINGS_LINKS`). Account deletion lives on Import and export.
- Every account has a password or a Google or GitHub login, because those are the only ways to sign up.

### Hosts

- API `BASE_URL` and `TRUSTED_ORIGINS` (`apps/api/wrangler.jsonc`): production `https://app.money-tracker.online`,
  staging `https://staging.money-tracker.online`. The web app and the API share that origin. Local dev runs on
  `localhost` with a per-worktree port (`dev-port` skill). `workers_dev` and preview URLs are off in both deploys.
  The production deploy refuses any other `BASE_URL` (`.github/workflows/deploy-production.yml`).
- The marketing site `apps/site` is a separate Worker; it never binds the app's database.
- Self-hosters deploy their own copy on Cloudflare with their own `BASE_URL` (README). Anything a passkey needs about
  "where am I" can come from `BASE_URL`, so no new variable is needed.

### The library

- The plugin is the separate package `@better-auth/passkey` (not in the lockfile yet; Context7 served the 1.7.15 docs
  as the closest indexed release). Options: `rpID`, `rpName`, `origin`, `authenticatorSelection`
  (`residentKey`, `userVerification`, attachment), `registration.requireSession` (default `true`; `false` plus
  `resolveUser` allows passkey-first sign-up), `advanced.webAuthnChallengeCookie`.
- Client: `passkeyClient()`; `authClient.signIn.passkey()` (also `{ autoFill: true }` for the browser's autofill
  suggestion with `autocomplete="username webauthn"`), `authClient.passkey.addPasskey({ name })`, list, update
  (rename), delete.
- It adds one table, `passkey` (`id`, `name`, `publicKey`, `userId` -> `user.id`, `credentialID`, `counter`,
  `deviceType`, `backedUp`, `transports`, `createdAt`, `aaguid`): a D1 migration plus the Drizzle schema entry in
  `packages/db/src/schema/auth.ts`. With `onDelete: 'cascade'` it goes with the user in `deleteUserData`
  (`apps/api/src/lib/user-data.ts`), like sessions and linked logins, which covers account deletion and demo removal.
- The table stores no "last used" time, so a list can show name and date added only.
- Worth checking at implementation time: `@simplewebauthn/server` (the plugin's dependency) under Workers with
  `nodejs_compat`; Playwright's Chromium virtual authenticator (CDP `WebAuthn.addVirtualAuthenticator`) for e2e.

### Upstream (`legacy/moneymatter`)

- `packages/backend/src/config/auth.ts`: `passkey({ rpID: AUTH_RP_ID || 'localhost', rpName: AUTH_RP_NAME, origin:
  AUTH_ORIGIN })`, registration needs a session (default). No passkey sign-up.
- Sign-in screen: one "Sign in with passkey" button (`components/auth/passkey-button.vue`), with a "last used" badge.
  No autofill.
- Settings > Security > Login methods: passkey count, "Add passkey", list with "Added {date}", rename, remove with a
  confirm dialog. Default name from the user agent, "Chrome on Mac" (`common/utils/device-name.ts`). The same page
  has active sessions, password change or set, and Google and GitHub connect and disconnect.
- A dismissible banner nudges users who have only a password to add Google or a passkey
  (`components/banners/recovery-method-banner.vue`).
- Demo users cannot register a passkey (`middlewares/block-demo-users.ts`, `common/const/demo.ts` `add_passkey`).

### Derived from existing rules

- A demo account may not add a passkey. The demo guard refuses endpoints that "tie the account to a person or a login"
  (`packages/auth/src/demo.ts` `RESTRICTED`; GLOSSARY "Demo account"), and a passkey is a login. The passkey
  registration endpoints join `RESTRICTED`, and the web control is disabled with a `DEMO_REFUSAL` text, as restore and
  delete are on Import and export.
- Passkeys are left out of the backup export and restore: a passkey only works against the server it was made for,
  and auth tables (sessions, linked logins) are not exported either.
- No switch: passkeys are always on, because they need no secret or provider, only `BASE_URL`.
- Email verification needs no new rule while adding a passkey needs a signed-in user: with mail on, signing in already
  requires a verified address.
- The name shown in the device's passkey prompt (`rpName`) is `money-tracker.online`.

## Proposed language (not yet in GLOSSARY.md)

- **Passkey**: a way to sign in without a password, kept by the user's device or password manager and unlocked with
  the device's fingerprint, face or PIN. One user can have several, one per device or manager. Avoid: security key
  (that is one kind of device), WebAuthn credential (in user-facing text).
- **Sign-in method**: one way a user can sign in to their user account: password, Google, GitHub or a passkey. Avoid:
  "account" or "login account" for these, since **Account** is a place where money is kept.

## Decisions

(none yet)

## Rejected options

(none yet)

## Rounds asked

### Round 1 (2026-12-08)

1. Passkeys only added to an existing account, no passkey sign-up.
2. A passkey belongs to the exact app address of each copy.
3. Sign-in screen: a passkey button and the browser's autofill suggestion.
4. A new Settings page "Sign-in" to list, add, rename and remove passkeys.
5. Default passkey name from the browser and device, renameable.
6. Adding a passkey needs a sign-in from the last 24 hours.
7. An email notice when a passkey is added.
8. No banner nudging users to add a passkey.
9. Password change, active sessions and Google or GitHub linking stay out of this task.
