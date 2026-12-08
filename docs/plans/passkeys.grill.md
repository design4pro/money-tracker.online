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

### Found after round 1

- `@better-auth/passkey` (source at `v1.7.30`, `packages/passkey/src/routes.ts`): both registration endpoints run
  `freshSessionMiddleware` when `requireSession` is on (the default). Better Auth's default `session.freshAge` is 24
  hours, measured from the session's `createdAt`; sessions last 7 days and are refreshed daily. An older session gets
  `403 SESSION_NOT_FRESH`. So decision 6 needs no option: the default already enforces it. `freshAge` is global and
  is not set today, so nothing else changes.
- Rename (`update-passkey`) and remove (`delete-passkey`) run only `sessionMiddleware` plus an ownership check.
- Registration defaults to `residentKey: 'preferred'`, `userVerification: 'preferred'`, any attachment; options passed
  as `authenticatorSelection` override them. Sign-in uses the same `userVerification` and checks it only when it is
  `required`.
- Passkey sign-in (`verify-authentication`) does not look at `emailVerified`.
- `/login` already takes `?redirect=` (`safeRedirectPath`) and has `sign-in` and `sign-up` modes.
- Better Auth has `emailAndPassword.revokeSessionsOnPasswordReset` (off by default; not set today).

### Derived from round 1

- Registration uses `residentKey: 'required'`: the passkey button and the autofill suggestion sign in without an
  email, which finds only discoverable passkeys. Any attachment (phone, laptop, password manager, security key).
- The passkey button and the autofill suggestion appear in the `sign-in` mode of `/login` only, since there is no
  passkey sign-up.
- The added-passkey notice is sent only when a mail sender is configured, like every other mail.
- The Settings page is `/settings/sign-in`, label "Sign-in", in `SETTINGS_LINKS`.
- Removing a passkey can never lock a user out: every user also has a password or Google or GitHub (decision 1).

## Decisions

1. Passkeys are only added to an existing user account; there is no passkey sign-up (`registration.requireSession`
   stays on). Accepted by the user.
2. A passkey belongs to the exact host of each copy of the app: relying party id is the host of `BASE_URL`, `rpName`
   is `money-tracker.online`, and a ceremony is accepted from `BASE_URL`'s origin or an exact `TRUSTED_ORIGINS` entry
   (the plugin's `origin` option stays unset). ADR-0010. Accepted by the user; the trusted origins were added by the
   owner when the plan was implemented ("Allow trusted origins").
3. The sign-in screen offers a "Sign in with passkey" button and the browser's autofill suggestion on the email field
   (`autocomplete="username webauthn"`, conditional mediation). Accepted by the user.
4. A new Settings page, "Sign-in", lists the user's passkeys and lets them add, rename and remove one. Accepted by the
   user.
5. A new passkey's default name comes from the browser and device ("Chrome on Mac"); the user can rename it.
   (auto-accepted)
6. Adding a passkey needs a **recent sign-in** (within 24 hours). Accepted by the user.
7. The user gets an email notice when a passkey is added to their account. Accepted by the user.
8. No banner nudging users to add a passkey. (auto-accepted)
9. Password change, the active sessions list, and Google or GitHub connect and disconnect stay out of this task. They
   are separate rows in `docs/cloudflare-port/PARITY.md` section 1. Accepted by the user.
10. When the user's sign-in is not a **recent sign-in** (`403 SESSION_NOT_FRESH`), "Add passkey" opens a dialog that
    explains why and offers "Sign in again", which signs out and sends the user to `/login?redirect=/settings/sign-in`.
    Accepted by the user.
11. Renaming and removing a passkey need only a signed-in user (no recent sign-in); removing asks for confirmation in
    a dialog. Accepted by the user.
12. No email notice when a passkey is removed. Accepted by the user.
13. The added-passkey notice names the passkey and the time it was added, says what to do if the user did not add it
    (remove it and reset the password), and links to the Sign-in page. Accepted by the user.
14. Resetting a password signs out every session of that user (`emailAndPassword.revokeSessionsOnPasswordReset:
    true`), so someone who added a passkey from a stolen session loses that session. Accepted by the user.
15. Passkeys must verify the user, by fingerprint, face or PIN (`authenticatorSelection.userVerification:
    'required'`, which sign-in then checks too). Accepted by the user.
16. The remove dialog tells the user to also delete the passkey from their device or password manager; the WebAuthn
    Signal API is not used. Accepted by the user.
17. No limit on the number of passkeys per user. (auto-accepted)
18. No "last used" badge on the sign-in screen. Accepted by the user.
19. The Sign-in page shows passkeys only in this task; the other sign-in methods come with their own PARITY rows.
    (auto-accepted)
20. Passkey sign-in works for a user whose email is not verified (a user who added a passkey before mail was turned
    on); Better Auth's passkey sign-in does not check `emailVerified`, and nothing is added to make it. Accepted by the
    user.
21. The database stores a credential ID once: its index is unique, in the migration that creates the table. Owner,
    asked in review "should the database also forbid registering the same passkey ID twice?": "Add it (Recommended)".
22. Review of the pull request, not an owner question: a passkey name has at most 100 characters (refused by the server
    beyond that). The notice of decision 13 prints it on its own "Passkey name:" line, as one line of at most 60
    characters that a mail client does not turn into a link, because whoever holds a session chooses it. The autofill
    suggestion reports a failure only after the user picked a passkey.
23. Review of the pull request, not an owner question: the notice of decision 13 greets without the account name, which
    a session can rewrite to any text of any length.

## Rejected options

- Passkey-first sign-up (`requireSession: false` with `resolveUser`): a user could end up with a passkey as the only
  sign-in method, so losing the device would lose the account. (decision 1)
- Relying party id `money-tracker.online`, or separate `AUTH_RP_ID` and `AUTH_ORIGIN` variables as upstream.
  (decision 2, ADR-0010)
- Button only, without autofill, as upstream. (decision 3)
- Passkeys on a page that also carries password change, sessions and linking in this task. (decisions 4 and 9)
- A recovery-method banner as upstream. (decision 8)
- A password prompt in place before adding a passkey, instead of signing in again: users with only Google or GitHub
  have no password to type. (decision 10)
- A recent sign-in for rename and remove: neither adds a way in. (decision 11)
- An email notice on removal: removing a passkey cannot let anyone in. (decision 12)
- Keeping other sessions on password reset (Better Auth's default). (decision 14)
- `userVerification: 'preferred'` (the plugin's default): a security key without a PIN would sign in on possession
  alone. (decision 15)
- The WebAuthn Signal API to remove the passkey from the device: support is partial across browsers and password
  managers. (decision 16)
- A cap on passkeys per user. (decision 17)
- A "last used" badge as upstream. (decision 18)
- Refusing passkey sign-in until the email is verified. (decision 20)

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

Answers: "accept all" for 1, 2, 3, 4, 6, 7, 9; 5 and 8 (auto-accepted).

### Round 2 (2026-12-08)

1. When the sign-in is not recent, adding a passkey opens a dialog with "Sign in again", which signs out and returns
   to `/settings/sign-in`.
2. Renaming and removing a passkey need only a signed-in user; removal asks for confirmation.
3. No email notice when a passkey is removed.
4. The added-passkey notice names the passkey and the time, says what to do if it was not the user, and links to the
   Sign-in page.
5. Resetting a password signs out every session (`revokeSessionsOnPasswordReset: true`).
6. Passkeys must verify the user (`userVerification: 'required'`).
7. The remove dialog tells the user to delete the passkey from their device too; no WebAuthn Signal API.
8. No cap on passkeys per user.
9. No "last used" badge on the sign-in screen.
10. The Sign-in page shows passkeys only in this task.
11. Passkey sign-in works for a user whose email is unverified, when mail was turned on after they added it.

Answers: "accept all" for 1, 2, 3, 4, 5, 6, 7, 9, 11; 8 and 10 (auto-accepted). Recorded as decisions 10 to 20.

## Status

Frontier empty (2026-12-08). Ready for `spec-writer`.

### Shared language

**Sign-in method**, **Passkey** and **Recent sign-in** in `GLOSSARY.md`; the Settings page is "Sign-in". User-facing
text never says "WebAuthn credential" or "fresh session".

### Left to the implementer

- The hook that sends the added-passkey notice (a Better Auth `hooks.after` on the registration path, or the
  equivalent), and the notice's wording within decision 13.
- Error and cancel handling for the passkey button and the autofill suggestion, keeping `?redirect=`.
- Checking `@simplewebauthn/server` under Workers with `nodejs_compat`, and e2e with Playwright's virtual
  authenticator.
- Updating the Passkeys row of `docs/cloudflare-port/PARITY.md` when the work lands.
