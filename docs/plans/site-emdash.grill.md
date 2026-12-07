# Grill: site content managed in EmDash

Slug: `site-emdash`. Branch: `feat/site-emdash`. Research: `docs/research/emdash-site-cms.md` (EmDash 1.7.1).

## Owner's words

> I've merged PR #205, but I think it needs changes, because the content on the site is to be managed by the emDash
> CMS, rather than generated from Markdown files.

## Decisions

- **EmDash manages site content.** From the owner's words above, not a recommendation. ADR-0008.
- **Scope: the home page, the Privacy Policy and the Terms of Service all move to EmDash.** (auto-accepted, round 1 Q1)
- **Release PR #208 may go out as it is.** The legal placeholders are filled before the production Access application
  on the whole site is removed (Launch). (auto-accepted, round 1 Q2)
- **Editors sign in through Cloudflare Access on the admin pages, one Access rule per environment.** EmDash's
  `access()` auth mode; passkeys, providers and invites are off. (round 1 Q3, accepted by the owner)
- **Only the owner edits.** One editor. (round 1 Q4, accepted by the owner)
- **Production holds the real content; staging is for trying changes.** Nothing copies staging content to production.
  (round 1 Q5, accepted by the owner)
- **The site gets its own resources, never the app's.** D1 `money-tracker-site` and `money-tracker-site-staging`; R2
  `money-tracker-site-media` (new) and `money-tracker-site-staging-media` (existing, empty, reused). The empty bucket
  `money-tracker-emdash-staging-media` and the Access application on `staging.money-tracker.online/_emdash` are
  deleted; the owner was told accepting includes deleting them. (round 1 Q6, accepted by the owner)
- **Pages render per request with no route cache.** (auto-accepted, round 1 Q7)
- **Only the scheduled-publishing cron is enabled.** `mcp: false`, no plugins, no co-editing. (auto-accepted, round 1
  Q8)
- **One PR.** Production is behind Access until Launch, so the window in which a fresh production database shows the
  error page is visible only to the operator's team. (round 1 Q9, accepted by the owner)
- **Technical defaults confirmed as listed under "Spec defaults" below:** exact version pins at or above 1.7.0,
  `migrations: auto`, GitHub figures fetched at build time, an uncached error page on a database failure, separate
  deploy allowlists per Worker, e2e seeding the starting content into a fresh database. (auto-accepted, shown to the
  owner as pending in round 1)

## Facts settled from the repo and the account (no question needed)

Checked 2026-12-07 with `gh`, `curl` and read-only Cloudflare API calls.

- **Production site is not public.** A Cloudflare Access application named `money-tracker.online` covers
  `money-tracker.online` and `www.money-tracker.online` and allows only the `design4.pro` email domain;
  `https://money-tracker.online/` and `/privacy` answer 302 to the Access login. Launch, in glossary terms, has not
  happened.
- **Staging site is public and indexable.** `https://site-staging.money-tracker.online/privacy/` answers 200 with the
  placeholder text; `robots.txt` allows all general crawlers and the page has no `noindex`.
- **Release PR #208** (develop to main) is open and carries only PR #205's three commits (legal pages, privacy policy
  fixes, FAQ corrections). Only a maintainer merges it.
- **Placeholders in the legal pages:** `[EFFECTIVE DATE]`, `[REGISTERED COMPANY NAME]`, `[REGISTERED ADDRESS]`,
  `[REGISTRY AND TAX NUMBERS]` on both pages, `[INTERNATIONAL TRANSFER SAFEGUARDS]` on the privacy page. PR #205 also
  lists ten proposed commitments (minimum age 16, notice periods, no consent banner, ...) the owner has not confirmed.
- **Issue #188** (turn the live demo on in production) asks whether a privacy policy is needed before the demo goes
  public.
- **The account already has R2** (buckets exist) and uses Cloudflare Access widely. The Workers plan could not be read
  (subscriptions endpoint 403); the repo assumes Workers Paid.
- **Leftovers from an earlier EmDash attempt:** R2 buckets `money-tracker-emdash-staging-media` (created 2026-11-22) and
  `money-tracker-site-staging-media` (2026-11-26), both empty, location EEUR; an Access application
  "Money Tracker Staging CMS" on `staging.money-tracker.online/_emdash` allowing one email. That host is the app's
  staging host, not the site's (`site-staging.money-tracker.online`), so that application protects nothing EmDash would
  serve. No D1 database for the site exists (`money-tracker` and `money-tracker-staging` are the app's).
- **The owner's other EmDash sites** gate `/_emdash/admin` with an Access application allowing one email.
- **Hosts after the change:** production CMS admin at `money-tracker.online/_emdash/admin`; staging at
  `site-staging.money-tracker.online/_emdash/admin`.

## Spec defaults (technical, not put to the owner)

The spec-writer adopts these unless a later answer contradicts them:

- Pin `emdash` and `@emdash-cms/cloudflare` to the same exact version, never below 1.7.0.
- EmDash core migrations run in `auto` mode; no workflow step.
- Repository figures (GitHub stars and the like) stay computed at build time, not fetched by the Worker per request.
- `PUBLIC_DEMO_ENABLED` stays a build-time switch.
- When the database errors or a page has no published entry, visitors get an uncached error response, not an empty
  page.
- Deploy config checks get per-Worker allowlists for the site's D1 database and R2 bucket, so the API check cannot
  accept the site database and the reverse.
- e2e seeds through `dev-bypass` from a wiped local state; the seed carries today's text so the existing assertions keep
  working.
- Preview links map to the real routes (`/`, `/privacy`, `/terms`) through `urlPattern`.
- Editorial rules now written as code comments in `home.ts` (for example the MCP section must not imply it works today)
  move into the help text of the matching EmDash fields.
- Access: an application on `/_emdash/*` per host and a Bypass application for visitor media routes
  (`/_emdash/api/media/file`); `CF_ACCESS_AUDIENCE` set per environment as a Worker secret.
- No collection enables search, so `wrangler d1 export` keeps working.

## Round 1 (asked 2026-12-07)

1. Scope: home page and legal pages both in EmDash. (auto-accepted)
2. What happens to the placeholder legal pages before the next release. (auto-accepted)
3. How editors sign in to the CMS. Accepted.
4. Who may edit. Accepted.
5. Which environment holds the real content. Accepted.
6. Separate database and storage for the site, and the leftovers. Accepted.
7. Page rendering: per request, no cache. (auto-accepted)
8. Optional EmDash features. (auto-accepted)
9. Rollout in one PR or two. Accepted.

Owner's answer to the five put to them (3, 4, 5, 6, 9), verbatim: "accept all".

## Facts settled after round 1

- **No post-deploy check exists.** `deploy-staging.yml` and `deploy-production.yml` deploy and stop; nothing requests
  the live pages afterwards.
- **Screenshots are generated, not hand-made.** `pnpm -F @mt/site screenshots` (`scripts/capture-screenshots.mjs`)
  writes them into `src/assets/screenshots/`; `Screenshot.astro` picks light/dark and desktop/mobile variants.
- **e2e ties the privacy policy to code behaviour.** `legal.spec.ts` asserts "4 hours", "30 days", each cookie name and
  the supervisory authority; it also asserts the `[REGISTERED COMPANY NAME]` placeholder is shown.
- **The privacy policy says** the website's code "sets no cookies and stores nothing in your browser". Visitors still
  get none; the editor gets an Access cookie and an EmDash session cookie on `money-tracker.online`.
- **The site serves no `robots.txt` of its own** (`apps/site/public` has none); EmDash would serve one.

## Round 2 (asked 2026-12-07)

1. Home page content model: fixed sections with fields, not free blocks.
2. Screenshots stay generated in the repo; an editor picks one by name.
3. URLs the code depends on stay in code; other links and all labels are content.
4. The starting content is not updated when production changes.
5. No automated check of live content; e2e checks the starting content.
6. History and recovery: revisions on, D1 Time Travel, no extra backup job.
7. Privacy wording: "no cookies for visitors", no section on editor accounts.
8. Search engines: staging never goes live in EmDash; production goes live at Launch.
9. The Access rules allow one email address.

Answers: pending.

## Open frontier after round 2

Depends on round 2: the exact field list per home section (follows Q1 to Q3), and whether the legal-text assertions
leave `legal.spec.ts` (follows Q5).

## Rejected options

- Legal pages staying in Markdown under PR review (round 1 Q1).
- Sharing the app's D1 database or media bucket (round 1 Q6).
- Passkeys alone, or passkeys behind an Access gate (round 1 Q3).
- Workers Cache with tag purges (round 1 Q7).
- MCP endpoint, plugins, co-editing (round 1 Q8).
- Two PRs (round 1 Q9).
