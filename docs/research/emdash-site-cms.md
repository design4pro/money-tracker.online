# Managing the marketing site's content with EmDash

Date: 2026-12-07. Branch: `feat/site-emdash`. Repo state: `origin/develop` at `15bb0e15` (PR #205 merged).

## Question

What does it take to manage the content of `apps/site` (Astro, `@astrojs/cloudflare`, `output: 'server'`, a Cloudflare Worker) with the EmDash CMS? Behind it: the owner wants the content "managed by the emDash CMS, rather than generated from Markdown files".

## Sources and method

- EmDash 1.7.1 (npm `latest`, released 2026-12-07): npm metadata, the [repository](https://github.com/emdash-cms/emdash) at commit [`90c44c1`](https://github.com/emdash-cms/emdash/tree/90c44c185ca8b7e4235713177bdb4cb7a241efe3), its docs (published at https://docs.emdashcms.com), issues and security advisories. The commit is `main` after the 1.7.1 release, so a docs sentence may describe something not yet released.
- Cloudflare developer docs, fetched 2026-12-07.
- A throwaway prototype outside the repo: the repo's `astro` 7.4.14, `@astrojs/cloudflare` 14.4.10 and `wrangler` 4.170.0 plus `emdash` and `@emdash-cms/cloudflare` 1.7.1, built and run locally (`wrangler dev` and `astro dev`). Claims from it are marked **(prototype)**. Nothing was deployed.
- Context7 was not available.

Statements marked **Inference** are conclusions of this note, not something a source says.

## Answer

EmDash can be added to the site at the versions the repo already uses. It is MIT licensed, which fits an AGPL-3.0 repo. It is not a swap of the content source; it turns a static marketing site into a database-backed application with a login:

1. **New resources per environment:** a D1 database and an R2 bucket. The `SESSION` KV namespace already exists. A Cron Trigger and a custom Worker entry point are needed for scheduled publishing and maintenance. Durable Objects and Worker Loader are optional.
2. **Rendering changes:** the three pages must stop being prerendered and render per request, optionally behind Workers Cache.
3. **Content leaves git:** after first setup, each environment's database is the source of truth. A deploy does not update content, so legal text changes no longer go through a PR or the e2e tests.
4. **Both deploy workflows must change:** their config check rejects the new build (`r2_buckets`, the new D1 database, and `cache` if route caching is on).
5. **A human has to act before the pages work:** create resources, run the setup wizard on each host and choose the seed content. Until then the CMS-backed pages are empty, and an unclaimed setup wizard gives admin rights to whoever finishes it first.

Using the Workers Paid plan is advisable (the repo already assumes it).

## 1. Licence and maturity

### Licence

- `emdash` and `@emdash-cms/cloudflare` are MIT, copyright Cloudflare Inc. ([LICENSE](https://github.com/emdash-cms/emdash/blob/90c44c185ca8b7e4235713177bdb4cb7a241efe3/LICENSE), `npm view emdash license`).
- The FSF lists the Expat (MIT) licence as compatible with the GNU GPL ([licence list](https://www.gnu.org/licenses/license-list.html#Expat)).
- `pnpm licenses list --prod` on the prototype **(prototype)**: mostly MIT, with ISC, BSD, Apache-2.0, 0BSD and BlueOak. The copyleft entries are `@wordpress/block-serialization-default-parser` (GPL-2.0-or-later), `@img/sharp-libvips-*` (LGPL-3.0-or-later), `lightningcss` (MPL-2.0) and `dompurify` (MPL-2.0 or Apache-2.0).
- **Inference:** nothing found conflicts with AGPL-3.0. This is not legal advice, and the list was not audited package by package.

### Maturity

- The README calls EmDash "stable and ready for production"; core packages follow semantic versioning, first-party plugins are still `0.x` ([README, Status](https://github.com/emdash-cms/emdash/blob/90c44c185ca8b7e4235713177bdb4cb7a241efe3/README.md#status)).
- It is young. The repository was created 2026-04-01; 1.0.1 shipped 2026-09-28, then 1.1 to 1.7.1 in the following ten weeks (`npm view emdash time`). About 14,750 stars and 279 open issues and PRs on 2026-12-07 (GitHub API).
- Ten security advisories were published on 2026-12-07, five rated high, four medium and one low, all fixed in 1.7.0 ([advisories](https://github.com/emdash-cms/emdash/security/advisories)). Three concern `/_image` on Node.js only. Others include sandboxed plugin escapes, development-only endpoints enabled in builds made with a non-production `NODE_ENV` ([GHSA-r8qx-6fp3-32j5](https://github.com/emdash-cms/emdash/security/advisories/GHSA-r8qx-6fp3-32j5)), clickjacking of OAuth consent.
- **Inference:** expect frequent upgrades, some of them security driven. Pin `emdash` and `@emdash-cms/cloudflare` to the same exact version (the latter requires it as a peer, [updating](https://docs.emdashcms.com/deployment/updating/)) and never go below 1.7.0.

## 2. Compatibility with the repo's versions

| Item                    | Repo                                  | EmDash 1.7.1 requires                                                                                          |
| ----------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Astro                   | 7.4.14 (`pnpm-lock.yaml`)             | `>=6.0.0-beta.0` (npm `peerDependencies`)                                                                      |
| `@astrojs/cloudflare`   | 14.4.10                               | `>=12.0.0`; EmDash's own catalog uses `^14.3.1`                                                                |
| `@astrojs/react`, React | 7.1.9, 19.3.1                         | `>=5.0.0-beta.0`, `^18 \|\| ^19`                                                                               |
| `wrangler`              | 4.170.0                               | `>=4.99.0`                                                                                                     |
| Node                    | `.nvmrc` 24.22.1, engines `>=22.23.4` | `>=22.16`; docs ask 22.23.4 with Astro 7.4+ ([existing project](https://docs.emdashcms.com/existing-project/)) |

- The prototype installed and built with these versions **(prototype)**. A fresh resolution picked `@cloudflare/vite-plugin` 1.72.1, which wants `wrangler ^4.171.0`; the repo's lockfile has 1.70.2, which I pinned. Check the lockfile diff when adding the dependency.
- The docs have no Cloudflare walkthrough for an existing project; the existing-project page uses Node and points to the [Cloudflare guide](https://docs.emdashcms.com/deployment/cloudflare/).

### The README section "EmDash (not wired yet)"

| Claim                                            | Verdict                                                                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Astro integration `emdash/astro`                 | Correct.                                                                                                            |
| `d1()` from `emdash/db`                          | Wrong for 1.7.1: `emdash/db` exports no `d1`. `d1()` and `r2()` come from `@emdash-cms/cloudflare` **(prototype)**. |
| Needs D1, R2 and KV                              | Mostly. The KV needed is the `SESSION` binding the site already has; a second KV for object caching is optional.    |
| First admin passkey created on the deployed host | Correct for the default auth mode.                                                                                  |
| "Confirm the EmDash licence first"               | MIT, see above.                                                                                                     |

## 3. Bindings, plan and cost

### What the config needs

Source for the table: [Cloudflare deployment guide](https://docs.emdashcms.com/deployment/cloudflare/), [plugin sandbox](https://docs.emdashcms.com/deployment/plugin-sandbox/).

| Need                                       | Config                                                                                                                | Required?                                                                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Database                                   | `d1_databases`, binding `DB`                                                                                          | Yes                                                                                                             |
| Media, site export/import, JSON backups    | `r2_buckets`, binding `MEDIA`                                                                                         | Yes in practice (the default is a local directory, which a Worker lacks; running without storage was not tried) |
| Admin sessions                             | `kv_namespaces`, `SESSION`                                                                                            | Already present                                                                                                 |
| Worker entry                               | `main: "./src/worker.ts"` re-exporting `EmDashWorker` as default, plus `EmDashRoom`, `EmDashRoomSite`, `PluginBridge` | Yes for cron and scheduled cache purges                                                                         |
| Scheduled publishing, backups, maintenance | `triggers.crons` (template: every minute)                                                                             | Needed for those features                                                                                       |
| Co-editing                                 | `durable_objects` `EMDASH_ROOMS` with `exports`, or with `migrations` and `new_sqlite_classes`                        | No; off by default, edit locks otherwise                                                                        |
| Sandboxed or registry plugins              | `worker_loaders` `LOADER`                                                                                             | No; needs Workers Paid                                                                                          |
| Email (magic link, invites by mail)        | `send_email` binding or SMTP secrets                                                                                  | No, but there is no passkey recovery without it                                                                 |
| Image resizing                             | `images` binding                                                                                                      | No; the site's `imageService: 'passthrough'` leaves it out                                                      |
| Object cache                               | second KV namespace                                                                                                   | No                                                                                                              |
| Plugin secret encryption                   | secret `EMDASH_ENCRYPTION_KEY`                                                                                        | Only for plugins with secret settings ([secrets](https://docs.emdashcms.com/deployment/secrets/))               |

The built Worker's server JavaScript was about 20 MB uncompressed (5.4 MB gzip) **(prototype)**. The limit is 64 MiB uncompressed on both plans ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/#worker-size)).

### Plan

- The docs say a site without sandboxed plugins deploys on Workers Free. An open issue reports otherwise in practice: 46% of requests over the 10 ms CPU limit and about 1% killed ([#4218](https://github.com/emdash-cms/emdash/issues/4218)). A maintainer measured about 22 ms for a save and 50 database queries, and suggested Workers Paid meanwhile (same issue). Free also allows only 50 D1 queries per invocation ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)) and 5 Cron Triggers per account.
- `docs/cloudflare-port/PARITY.md` already states "Workers Paid plan" for sign-in, and `apps/api/wrangler.jsonc` sets `limits.cpu_ms`. **Inference:** the account is on Paid. I did not check the account itself.

### Cost

- Workers Paid: 5 USD per month minimum for the account, including 10M requests and 30M CPU-ms; D1 includes 25B rows read and 50M written per month; KV 10M reads ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)).
- R2: 10 GB-month, 1M Class A and 10M Class B operations free per month ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)). The account needs an R2 subscription, added through a checkout flow ([get started](https://developers.cloudflare.com/r2/get-started/)).
- Cloudflare Access, if used: free up to 50 users ([plans](https://www.cloudflare.com/plans/sase-zero-trust.md)).
- **Inference:** on an account that already pays for Workers, a small marketing site stays inside the included amounts. A per-minute cron adds about 43,000 invocations per month per environment.

## 4. Admin setup, authentication and security

### Setup and sign-in

- Admin lives at `/_emdash/admin` on the same host. A new site redirects to a wizard: site title, optional sample content, email, then a passkey or a configured provider. The first user is Admin; the email is not verified ([authentication](https://docs.emdashcms.com/guides/authentication/#set-up-the-first-user)).
- Passkeys are bound to the hostname. Staging and production each get their own setup, admin and passkeys; register a second passkey as backup. A sole admin who loses all passkeys with no email provider must reset authentication in the database (same page).
- Other methods: GitHub, Google, Microsoft or Atmosphere providers (each can create the first admin), or Cloudflare Access.
- Roles: Subscriber, Contributor, Author, Editor, Admin.

### Protecting the admin

- **The first-claim window.** The docs warn for previews: "the first visitor to finish the wizard becomes the administrator" ([preview deployments](https://docs.emdashcms.com/deployment/cloudflare/#preview-deployments)). The setup routes only refuse once setup is complete (`packages/core/src/astro/routes/api/setup/`). The same applies to a fresh production database.
- **Cloudflare Access as the auth mode** (`auth: access({ teamDomain, audienceEnvVar })`): an Access application on `/_emdash/*` per hostname, a second Bypass application for visitor routes such as `/_emdash/api/media/file`, and the `CF_ACCESS_AUDIENCE` secret. Passkeys, providers, magic links and invites are then disabled; `autoProvision` is on by default with role Author, and the first Access user becomes Admin, so the Access policy decides who gets in ([Cloudflare Access](https://docs.emdashcms.com/guides/authentication/#cloudflare-access)).
- **Inference, untested:** an Access application used only as a gate in front of `/_emdash/*`, keeping passkey auth, would close the first-claim window at the cost of two logins. EmDash does not document this combination.

### Considerations on a public host

Observed on the built Worker **(prototype)**:

- Anonymous visitors got no `Set-Cookie`.
- Content API, manifest and MCP answered 401 anonymously. Both dev-bypass routes answered 403 in the production build.
- EmDash adds `X-Frame-Options: SAMEORIGIN` and `Permissions-Policy` to public responses, and serves its own `/robots.txt` and `/sitemap.xml`.

From the docs and source:

- A strict Content-Security-Policy is set on `/_emdash` routes, admin and API ([csp.ts](https://github.com/emdash-cms/emdash/blob/90c44c185ca8b7e4235713177bdb4cb7a241efe3/packages/core/src/astro/middleware/csp.ts)); public pages are left to the site.
- The MCP endpoint `/_emdash/api/mcp` is on by default (bearer token required); `mcp: false` removes it ([configuration](https://docs.emdashcms.com/reference/configuration/#mcp)).
- Login and registration endpoints are rate limited per IP ([rate limits](https://docs.emdashcms.com/guides/authentication/#authentication-rate-limits)).
- Native plugins run unsandboxed in the Worker. With no `sandboxRunner`, the plugin registry is not enabled.
- If an R2 bucket gets a public domain, the `backups/` prefix is exposed with it ([public R2 access](https://docs.emdashcms.com/deployment/cloudflare/#public-r2-access)).

**Inferences:**

- Give the site its own D1 database. Sharing the app's database would put the CMS and its plugins next to financial records.
- `money-tracker.online` and `app.money-tracker.online` are the same site in browser terms. A script injection in a dynamic CMS on the apex is a more relevant risk to the app than one on static pages. Review the app's CSRF and cookie scoping before launch.
- The privacy policy says the website's code "sets no cookies and stores nothing in your browser". That stays true for visitors but not for editors who sign in (an `astro-session` cookie; Access adds its own). The wording, and the processing of editor accounts, need a look.

## 5. Content model and content movement

### Modelling

- Collections and fields are stored in the database, one SQL table per collection. Field types include `string`, `text`, `url`, `select`, `image`, `portableText`, `repeater`, `json`, `blocks` ([field types](https://docs.emdashcms.com/reference/field-types/)).
- A `blocks` field is an ordered page composition of versioned block types; the Astro route maps each type to a component ([blocks](https://docs.emdashcms.com/guides/blocks/)). Blocks cannot nest blocks; repeaters cannot contain rich text.
- Menus and site settings are separate features that can hold the footer links and titles.

**Inference, one possible mapping of `src/content/home.ts`:**

| Today                                           | EmDash                                                                                                                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hero`, `mcp`, `openSource`, `demo`, `finalCta` | one block type each in a `pages` entry `home`                                                                                                                          |
| `showcase`, `features`, `faq`                   | blocks with a `repeater` (title, text, icon `select`, question/answer)                                                                                                 |
| `showcase[].image`                              | a `select` naming the repo screenshot, which keeps the four light/dark and desktop/mobile variants from `Screenshot.astro`; media uploads would need four image fields |
| `footerColumns`, `links`                        | menus and fields                                                                                                                                                       |
| `demoEnabled`, repository figures               | stay in code                                                                                                                                                           |
| `privacy.md`, `terms.md`                        | two entries with a `portableText` body, rendered by `<PortableText>` from `emdash/ui`                                                                                  |

The comment on `mcp` ("nothing here may say or imply that it works today") and similar editorial rules would no longer be enforced by code review.

### Rich text for the legal pages

- The editor supports headings, lists, links, code and tables ([working with content](https://docs.emdashcms.com/guides/working-with-content/)).
- `emdash/client` exports `markdownToPortableText`. Run on the two legal files it kept headings, list items, links and the privacy table. Converting back differed in 12 and 4 lines; the ones inspected were added escapes around `[PLACEHOLDER]` text **(prototype)**. Review the rendered pages after conversion.

### Seeding from files

- A seed file (`.emdash/seed.json`, the `package.json#emdash.seed` path, or `seed/seed.json`) holds block types, collections, menus, settings and content. It is embedded in the build ([seed files](https://docs.emdashcms.com/themes/seed-files/)).
- Schema and structure are applied once, on the first request before setup is complete. **Content is applied only if the administrator chooses it in the wizard.** A changed seed does nothing to an existing database.
- Without a seed, a built-in blog model is created.
- `emdash seed` writes only to local SQLite, not D1. The Markdown files cannot be read by the seed directly; the converted Portable Text goes into the JSON.

### Moving schema and content between environments

| Layer                       | How it moves                                                                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EmDash core tables          | Applied by the Worker at runtime (`migrations: auto`, the default), or by `emdash migrate` as a pipeline step ([core migrations](https://docs.emdashcms.com/deployment/core-migrations/)) |
| Your collections and fields | Admin UI, or `emdash schema` against each live site with an API token; the commands are not idempotent ([schema evolution](https://docs.emdashcms.com/deployment/schema-evolution/))      |
| Content                     | Admin UI, or `emdash content get/create/update` per environment ([CLI](https://docs.emdashcms.com/reference/cli/#emdash-content))                                                         |
| A whole site                | Site package export and import, only into an empty site; no users or secrets ([site transfer](https://docs.emdashcms.com/guides/site-transfer/))                                          |
| Recovery                    | D1 Time Travel (30 days on Paid) plus a separate R2 copy; EmDash's JSON backup cannot be restored ([backups](https://docs.emdashcms.com/guides/backups/))                                 |

`wrangler d1 export` fails once a collection has search enabled (FTS5 tables); the backups page gives a table-by-table procedure.

There is no merge of content from staging into a populated production site.

### Drafts and preview

- Entries are draft, scheduled or published; with `revisions`, edits stay private until published ([content lifecycle](https://docs.emdashcms.com/reference/content-lifecycle/)).
- "View on site" makes a signed, expiring preview link. The default path is `/{collection}/{id}`, so routes at `/`, `/privacy` and `/terms` need `urlPattern` or `EMDASH_PREVIEW_PATH_PATTERN` ([preview](https://docs.emdashcms.com/guides/preview/)). Mapping the root page was not tried.
- A new site starts in EmDash's own "staging" status: `<EmDashHead>` emits `noindex` until an admin selects **Go live** ([SEO](https://docs.emdashcms.com/guides/seo/#hide-a-site-until-it-goes-live)). This is unrelated to the repo's staging environment.

## 6. Rendering: server, cached or prerendered

- A prerendered page "shows the content available at build time" and does not change until rebuilt ([querying content](https://docs.emdashcms.com/guides/querying-content/), [why EmDash](https://docs.emdashcms.com/why-emdash/)). The build has no access to the deployed D1: a prerendered test page queried the empty local database and rendered no entry **(prototype)**. So `export const prerender = true` must go from the three pages.
- Route caching is available: `cache: { provider: cacheCloudflare() }` plus `routeRules`. A hit does not run the Worker, and publishing purges by tag ([route caching](https://docs.emdashcms.com/deployment/route-caching/)).
  - Purges are limited to 5 per minute with a burst of 25 per account; a refused purge leaves the page stale until `maxAge`.
  - Every deploy empties the cache unless `cross_version_cache` is set.
  - Set `toolbar: "client"` so editors see the edit control on cached pages.
  - With Workers Cache, static asset requests also count as billed requests ([Workers Cache](https://developers.cloudflare.com/workers/cache/)).

Build-time versus request-time effects on current code (**Inference** from `apps/site/src`):

- `getRepoFiguresOnce` would call the GitHub API from the Worker, per isolate and unauthenticated, instead of once per build. It needs its own caching or a build-time constant. Do not give it a token through `import.meta.env`: Vite writes such values into the server bundle ([secrets](https://docs.emdashcms.com/deployment/secrets/)).
- `PUBLIC_DEMO_ENABLED` stays a build-time switch.
- The screenshot imports and `Astro.site` canonical URLs keep working in principle; not tried.
- A database error or an empty database now reaches visitors. Decide on a fallback or an error response that is not cached.

## 7. Local dev, CI and e2e

- `astro dev` runs D1, R2 and KV locally; no Cloudflare account or secrets are needed. State persists in `apps/site/.wrangler/state`, so each worktree has its own database.
- `GET /_emdash/api/setup/dev-bypass` (only under `astro dev`) applies the seed with content, creates a dev admin and marks setup complete. After calling it the test page showed the seeded title **(prototype)**. EmDash's own e2e tests use it. `?token=1` also returns an API token.
- **Inference for Playwright:** add a global setup that calls dev-bypass before the specs; wipe `.wrangler/state` first, because an existing database keeps old content when the seed changes. `home.spec.ts` and `legal.spec.ts` can keep their assertions if the seed carries today's text.
- What the tests then prove changes: they check the **seed**, not production. Assertions that tie the privacy policy to code behaviour (cookie names, 4 hours, 30 days) no longer stop a divergent edit in production. A post-deploy smoke check against the live pages would be a separate addition.
- `scripts/e2e.mjs` runs the suite twice (demo off and on); the seeding must work on both runs.
- The first cold `astro dev` request took about three minutes in the prototype, on a machine with a load average near 200, and a second attempt did not finish in 170 s. These timings are not usable. Measure on CI: the site's Playwright `webServer` timeout is 120 s.
- `emdash-env.d.ts` (generated types) is produced by the dev server; commit it so `astro check` works in CI. Add `.emdash/migrations.json` to `.gitignore`.

## 8. Deploy workflows

I ran the `CHECK_DEPLOY_CONFIG` script from `deploy-staging.yml`, with `wrangler` 4.170.0, against the prototype's staging build (**prototype**; the production script was read, not run, and has the same `KNOWN` list):

| Generated key                                                                          | Result today                            |
| -------------------------------------------------------------------------------------- | --------------------------------------- |
| `r2_buckets`                                                                           | Fails: "this check does not know it"    |
| `d1_databases` (new database)                                                          | Fails: id and name not on the allowlist |
| `cache` (only with `cacheCloudflare()`)                                                | Fails: unknown key                      |
| `durable_objects`, `migrations`, `triggers.crons`, `kv_namespaces`, `main`, `previews` | Pass                                    |

Changes needed in `deploy-staging.yml` and `deploy-production.yml`:

1. A `r2_buckets` entry in `KNOWN` (fields `binding`, `bucket_name`) with new `STAGING_R2_BUCKETS` / `PRODUCTION_R2_BUCKETS` allowlists.
2. Add the site databases to `*_D1_IDS` and `*_D1_NAMES`. **Inference:** those lists are shared by all three Workers' checks, so the API check would then accept the site database and the reverse; per-step allowlists would be tighter.
3. If route caching is on, a `cache` entry (fields `enabled`, `cross_version_cache`).
4. If co-editing is on, use `migrations`: `exports` is refused outright.
5. Any later `worker_loaders`, `send_email`, `images` or `placement` key fails until reviewed.

Also:

- **Core migrations.** The deploy job runs no checkout code, so it cannot run `emdash migrate` as the docs' CI example does. `auto` mode needs no workflow step; a deployed Worker refuses (503) only migrations over about 5,000 content rows, far above this site. **Inference:** keep `auto`. The trade-off: an EmDash upgrade migrates the database on the first request, with no pre-deploy step and no automatic backup.
- **Resources must be pinned by id.** Wrangler can auto-provision D1 and R2, but the check rejects an unpinned database.
- `scripts/ci/production-resources.test.mjs` pins the production resources and allowlists; extend it.
- The `build` job needs no new secrets: the prototype built without any Cloudflare credentials.
- README (Staging, Production, token permissions) needs the new resources.

## 9. Steps only a human can do

1. Decide the items below; confirm the Workers plan.
2. Add the R2 subscription (billing checkout) if the account has none.
3. Create the D1 databases and R2 buckets for staging and production, and give their ids and names for `wrangler.jsonc` and the workflow allowlists. The deploy workflows reject unpinned resources rather than provisioning them (`README.md`, Production).
4. Check the deploy API tokens cover the new bindings, and widen them if a deploy is refused.
5. If used: create the Access applications and policies, and set `CF_ACCESS_AUDIENCE` per environment; create OAuth apps; onboard an email sender domain.
6. Set any Worker secrets (`wrangler secret put`) and store `EMDASH_ENCRYPTION_KEY` safely if used.
7. Run the setup wizard on `site-staging.money-tracker.online`, then on `money-tracker.online`, immediately after the first deploy, choosing the seed content; register passkeys on two devices.
8. Review the converted legal text, fill the `[EFFECTIVE DATE]` and company placeholders, publish, and select **Go live** on production.
9. Review the `.github/` changes and merge the release PR.

**Inference on ordering:** ship in two steps so production never renders empty pages. First add EmDash, bindings and workflow changes while the pages still read from files; complete setup on both hosts; then switch the pages to the database.

## Unknown

- Whether the account is on Workers Paid and already has an R2 subscription.
- Whether the current deploy tokens (Workers Scripts, D1, KV, Account Settings, zone routes and DNS) can deploy a Worker with an R2 binding. The Cloudflare permission requirement was not checked.
- Nothing was run on Cloudflare: setup wizard against real D1, passkey flow, Access, Workers Cache purging, cron.
- The setup wizard's behaviour with this site's seed size (an open issue reports dev-bypass failing on new D1 databases for very large seeds, [#5261](https://github.com/emdash-cms/emdash/issues/5261)).
- Cold-start time of the site after the change, and dev-server start time in CI.
- Whether the CLI works through Cloudflare Access (service tokens). `emdash/client` has a `cf-access` module, not examined.
- Accessibility of EmDash's rendered rich text against the site's WCAG 2.2 AA tests.
- No audit of EmDash's outbound network calls or telemetry was done.

## Open decisions for the owner

1. **Go ahead at all, given the trade:** editing in an admin UI in exchange for a database, a login surface on the apex domain, frequent upgrades and legal text outside git review.
2. **Scope:** home page and legal pages, or only the home page with the legal pages staying in Markdown under PR review.
3. **Admin authentication:** Cloudflare Access as the auth mode, passkeys alone, or passkeys behind an Access gate (undocumented).
4. **Editors:** who, how many, and whether email (recovery, invites) is needed.
5. **Rendering:** plain server rendering, or Workers Cache with tag purging.
6. **Content source of truth:** edit staging then repeat in production, or edit production only and treat staging as test data; whether the seed file is kept in step.
7. **Optional features:** co-editing, scheduled publishing (cron), MCP endpoint, plugins. **Inference:** the smallest footprint is cron only, with `mcp: false` and no plugins.
8. **Rollout:** two PRs as suggested in section 9, or one with an accepted empty-page window.
