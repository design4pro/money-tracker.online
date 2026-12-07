# Grill: site content managed in EmDash

Slug: `site-emdash`. Branch: `feat/site-emdash`. Research: `docs/research/emdash-site-cms.md` (EmDash 1.7.1).

## Owner's words

> I've merged PR #205, but I think it needs changes, because the content on the site is to be managed by the emDash
> CMS, rather than generated from Markdown files.

## Decisions

- **EmDash manages site content.** From the owner's words above, not a recommendation. Scope (which pages) is open, Q1.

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

## Round 1 (asked 2026-12-07)

1. Scope: home page and legal pages both in EmDash.
2. What happens to the placeholder legal pages before the next release.
3. How editors sign in to the CMS.
4. Who may edit.
5. Which environment holds the real content.
6. Separate database and storage for the site, and the leftovers.
7. Page rendering: per request, no cache.
8. Optional EmDash features.
9. Rollout in one PR or two.

Answers: pending.

## Open frontier after round 1

Depends on round 1 answers: the ADR for EmDash as the content source (once scope is confirmed), the content model for
the home page (blocks versus fixed fields), what the privacy policy says about editors' sign-in cookies, and a smoke
check against live pages.

## Rejected options

None yet.
