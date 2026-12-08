# passkeys: add a passkey to a user account and sign in with it

Branch `feat/passkeys` (from `origin/develop`). Decisions: `docs/plans/passkeys.grill.md` (1 to 20). ADR-0010. Terms:
`GLOSSARY.md` "Sign-in" (**Sign-in method**, **Passkey**, **Recent sign-in**). PARITY section 1, row "Passkeys".

## Goal

A signed-in user opens Settings > Sign-in, adds a passkey (named after the browser and device, renameable), and from
then on signs in from `/login` with "Sign in with passkey" or the browser's autofill suggestion on the email field,
without typing a password. Adding one needs a **recent sign-in**; an older sign-in gets a dialog with "Sign in again".
The user can rename and remove passkeys; removing asks first and says to delete it from the device too. When mail is
configured the user gets a notice for every passkey added. A demo account cannot add one. Resetting a password signs
out every session. No passkey sign-up, no banner, no "last used" badge, no other sign-in methods on the page.

## Library facts (checked against `@better-auth/passkey@1.7.29` source and npm; Context7 serves 1.7.15 docs)

- Package `@better-auth/passkey`, exports `.` (`passkey`) and `./client` (`passkeyClient`); peers `better-auth ^1.7.29`.
  Pin it to the installed `better-auth` version (1.7.29). Depends on `@simplewebauthn/server` and `/browser` `^13`.
- Paths: `GET /passkey/generate-register-options` and `POST /passkey/verify-registration` (both
  `sensitiveSessionMiddleware` + `freshSessionMiddleware` while `registration.requireSession` is on, the default);
  `/passkey/generate-authenticate-options`, `/passkey/verify-authentication`; `/passkey/list-user-passkeys`,
  `/passkey/update-passkey`, `/passkey/delete-passkey` (session only, owner checked).
- `verify-registration` answers with the stored passkey row (`id`, `name`, `userId`, `createdAt`, ...), which an
  `after` hook can read from `ctx.context.returned`.
- Defaults: `rpID` is the host of `baseURL`; with no `origin`, expected origins are the `baseURL` origin plus the
  credential's reported origin when `trustedOrigins` lists it exactly. `userVerification` is enforced on both
  ceremonies only when it is `'required'`.

## Steps (one commit each)

1. **Schema and migration.** `packages/db/src/schema/auth.ts`: table `passkey` keyed `passkey` (the adapter finds it by
   that key), snake_case columns as the plugin's Drizzle output: `id` pk, `name`, `public_key` not null, `user_id` not
   null -> `user.id` `onDelete: 'cascade'`, `credential_id` not null, `counter` integer not null, `device_type` not
   null, `backed_up` boolean not null, `transports`, `created_at` (`timestamp`), `aaguid`; an index on `user_id` and a
   unique one on `credential_id`. `pnpm -F @mt/db generate` makes `packages/db/migrations/0015_*.sql`. Update the comment in
   `deleteUserData` (`apps/api/src/lib/user-data.ts`): passkeys go with the user too (cascade). Not exported in backups.
2. **Server plugin.** `packages/auth`: add `@better-auth/passkey`; `passkey({ rpID: host of baseURL, rpName:
   'money-tracker.online', authenticatorSelection: { residentKey: 'required', userVerification: 'required' } })` in
   `createAuth`, with `origin` unset (no attachment limit, no cap). `emailAndPassword.revokeSessionsOnPasswordReset:
   true`. A `before` hook on `/passkey/generate-register-options` sets the account name the device stores to the
   user's email, because the plugin client sends the passkey's name there. A `before` hook on
   `/passkey/verify-registration` and `/passkey/update-passkey` refuses a name over 100 characters
   (`PASSKEY_NAME_MAX_LENGTH`, shared with the rename field). `demo.ts` `RESTRICTED` gains the two registration paths. Add `nodejs_compat` to
   `packages/auth/wrangler.jsonc` so the tests run `@simplewebauthn/server` under the same flags as the API Worker. Fix
   the `AuthConfig.baseURL` doc comment: it is the web app's public origin.
3. **Added-passkey notice.** `packages/auth/src/emails/templates/passkey-added.tsx` and `renderPasskeyAdded` in
   `render.tsx`: says when the passkey was added (state the time zone shown), gives its name on its own "Passkey name:"
   line (one line, at most 60 characters, spaced so it cannot become a link), greets without the account name (the user
   can rewrite it, at any length), says what to do if the user did not add it (remove it on the Sign-in page and reset
   the password), links to `<web origin>/settings/sign-in`. It has no expiry, so
   either an expiry-free variant of `ActionEmail` or its own body. Sent from an `after` hook on
   `/passkey/verify-registration` (a small plugin hook with a matcher, so it works with or without the demo hooks)
   through the existing `deliver` (never awaited, mail on only with a sender).
4. **Settings > Sign-in page.** `SETTINGS_LINKS` gains `{ to: '/settings/sign-in', label: 'Sign-in' }`; route
   `apps/web/src/routes/_app/settings/sign-in.tsx` with a passkeys panel component. `lib/auth-client.ts` gets
   `plugins: [passkeyClient()]`. Lists each passkey's name and "Added {date}" with `LocalDateTime` formatting; "Add
   passkey" calls `authClient.passkey.addPasskey({ name: deviceName(navigator.userAgent) })` (`apps/web/src/lib/
   device-name.ts`, "Chrome on Mac"; if logic is copied from `legacy/moneymatter/.../common/utils/device-name.ts`, keep
   its AGPL notice). Rename in a `FormDialog`; remove in `ConfirmDialog` ("Remove passkey") whose text tells the user to
   also delete it from the device or password manager. `403 SESSION_NOT_FRESH` opens a dialog explaining a **recent
   sign-in** is needed, with "Sign in again": `authClient.signOut()` then `/login?redirect=/settings/sign-in`. A demo
   sees "Add passkey" disabled with `DEMO_REFUSAL.addPasskey`. A cancelled browser prompt shows no error.
5. **Sign-in screen.** `components/login-form.tsx`, `sign-in` mode only: "Sign in with passkey" button
   (`authClient.signIn.passkey()`), and the email field gets `autocomplete="username webauthn"` with
   `signIn.passkey({ autoFill: true })` started on mount when `PublicKeyCredential.isConditionalMediationAvailable()`
   resolves true (stopped on switching to `sign-up` or unmount). Success runs the same `onSuccess` as the password form,
   so `?redirect=` is kept. A cancel shows nothing; a failure shows the form's `role="alert"` text, except that the
   autofill suggestion stays silent about anything that fails before the user picks a passkey. `sign-up` keeps
   `autocomplete="email"` and has no passkey control.
6. **Docs.** PARITY section 1 "Passkeys" -> Done with the plan link; README environments note that passkeys follow
   `BASE_URL` (ADR-0010) and need no variable.

## Tests

Seams: Better Auth's HTTP handler (`createAuth(...).handler`, `packages/auth/test`, Workers pool on D1) for the
server, and Playwright with Chromium's virtual authenticator (CDP `WebAuthn.enable` + `addVirtualAuthenticator`
`{ protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true }`)
for the flows. Component tests in `apps/web/test` only for states e2e cannot reach cheaply.

- Step 1: `apps/api/test/demo.test.ts` "removes every D1 row of the user, the sessions, ..." also inserts a
  `passkey` row and expects it gone; `deleteUserData` covers account deletion by the same path.
- Step 2: `packages/auth/test/passkey.test.ts`: register options carry `rp.id` = baseURL host, `rp.name`,
  `residentKey: 'required'`, `userVerification: 'required'`; a session whose `created_at` is set 25 h back gets 403
  `SESSION_NOT_FRESH`, while update and delete still work on it; another user's passkey cannot be renamed or removed;
  a reset password revokes every session of the user (fake `EmailSender` captures the link). `apps/api/test/demo.test.ts`:
  a demo session gets 403 `demo_restricted` on both registration paths. Test `baseURL` equals the web origin here.
- Step 3: `emails.test.tsx` renders name, time, link and the what-to-do text in html and text. Hook: a completed
  registration sends one notice; none without a sender; none when verification fails. Drive `verify-registration` with a
  software ES256 authenticator (WebCrypto key, `none` attestation built with `@simplewebauthn/server/helpers`
  `isoCBOR`); if that proves too heavy, extract the hook body and test it with a crafted `returned` row.
- Step 4: unit `deviceName` (Chrome, Safari, Firefox, Edge on Mac, Windows, iPhone, Android, unknown); navigation
  test lists "Sign-in"; component tests: demo refusal, not-fresh dialog. e2e `apps/web/e2e/passkeys.spec.ts`: add
  (listed with default name and today's date), rename, remove after confirmation; not-fresh via `page.route` 403 ->
  dialog -> "Sign in again" lands on `/login?redirect=/settings/sign-in`; demo sees the control disabled. Update
  `e2e/helpers.ts` `PageName`/`SETTINGS_PAGES` and `settings-nav.spec.ts`; extend `a11y.spec.ts` to the new page.
- Step 5: component test: button and `username webauthn` only in `sign-in` mode. e2e: sign up, add a passkey, sign
  out, "Sign in with passkey" from `/login?redirect=/settings/tags` lands on Tags; with no authenticator credential the
  page stays on `/login` without a crash. Autofill selection lives in browser UI Playwright cannot drive; the attribute
  and the conditional request are covered by the component test.

## Acceptance criteria

- [ ] Migration `0015_*` creates `passkey` with a cascading `user_id` and a unique `credential_id`; deleting a user or a
      demo removes its passkeys.
- [ ] A passkey name over 100 characters is refused on registration and rename.
- [ ] Relying party id is the host of `BASE_URL`, `rpName` is `money-tracker.online`; no new variable (ADR-0010).
- [ ] A ceremony is accepted from `BASE_URL`'s origin or an exact `TRUSTED_ORIGINS` entry, not a wildcard match.
- [ ] Registration needs `residentKey` and `userVerification` `required`; a sign-in older than 24 h gets the
      "Sign in again" dialog, which returns the user to `/settings/sign-in` after signing in.
- [ ] Settings > Sign-in lists, adds (default name like "Chrome on Mac"), renames and removes passkeys; remove asks
      first and says to delete the passkey from the device.
- [ ] `/login` in `sign-in` mode offers "Sign in with passkey" and the autofill suggestion; `?redirect=` is kept.
- [ ] A demo account is refused 403 `demo_restricted` on registration and sees the control disabled with its reason.
- [ ] With a mail sender, adding a passkey mails a notice with name, time, what to do and a link; nothing on removal.
- [ ] Resetting a password signs out every session of that user.
- [ ] Passkeys are absent from the backup export; user-facing text never says "WebAuthn credential" or "fresh session".
- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` and the web e2e pass; PARITY row updated.

## Human-only steps

- None for the database: the staging and production deploy workflows run `wrangler d1 migrations apply --remote`
  before deploying the API, so `0015` lands with the code. No new secret, variable or dashboard setting.
- Smoke test on staging with a real device after merge (Touch ID or Windows Hello, and a phone through the QR prompt):
  the prompt shows `money-tracker.online`, sign-in works, the notice arrives. The virtual authenticator covers neither.
- Production as usual: the maintainer merges the release PR and approves the `production` environment.

## Origin

The plugin's `origin` option stays unset, so a ceremony is accepted from `BASE_URL`'s origin or an exact
`TRUSTED_ORIGINS` entry (ADR-0010). That is what makes passkeys work on the per-worktree port `dev-port` adds to
`TRUSTED_ORIGINS`; on staging and production both values are the same single origin.
