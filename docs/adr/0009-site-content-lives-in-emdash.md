# Site content lives in EmDash, in the site's own database

Status: accepted (2026-12-07). Grill: `docs/plans/site-emdash.grill.md`, research: `docs/research/emdash-site-cms.md`.

The **site content** (`GLOSSARY.md`) of the home page, the Privacy Policy and the Terms of Service is stored in EmDash
and edited in its admin at `/_emdash/admin`, not kept in `apps/site/src/content/` and changed through pull requests.

- Production holds the real site content. Staging holds content for trying changes; nothing copies it to production.
- The site has its own D1 databases (`money-tracker-site`, `money-tracker-site-staging`) and R2 media buckets
  (`money-tracker-site-media`, `money-tracker-site-staging-media`). It never binds the app's databases, and the deploy
  config checks keep a separate allowlist per Worker so neither Worker can be pointed at the other's database.
- Editors sign in through Cloudflare Access (EmDash's `access()` auth mode), one Access application per host on
  `/_emdash/*`, whose rule allows exactly one email address. EmDash's own passkeys, providers and invites are off.
  There is one editor.
- The home page is a fixed set of **sections** in code, in a fixed order. An editor changes their words and lists, not
  which sections exist or their order. The screenshots and the links the code depends on stay in the repo.
- Pages render per request with no route cache, so a publish shows on the next visit. A database error or a missing
  published entry gives an uncached error response.
- Only the scheduled-publishing cron is enabled. The MCP endpoint, plugins and co-editing are off.
- The **starting content** is written as readable files in `apps/site/seed/`, from which the seed file is generated.
  Local development and e2e apply it to a fresh database; a new staging or production site applies it in EmDash's
  setup.
- The header and footer have fixed link slots: an editor renames links and column titles but cannot add or remove a
  link, so the AGPL source link always stays.

## Why

The owner wants to change the site's words without a code change and a release. EmDash runs on the same Cloudflare
account and stack (Astro on Workers) as the site, and the owner already runs it on other sites.

A separate database keeps the CMS, its admin sessions and any future plugin away from financial records. Access reuses
the sign-in the owner already has for the production site and the other EmDash sites, and closes EmDash's first-claim
window: on a fresh database the first visitor to finish setup becomes administrator, and Access decides who can reach
setup at all.

## Considered options

- **Keep Markdown and TypeScript files under PR review.** Every wording change would need a pull request and a release,
  which is what the owner asked to stop.
- **Only the home page in EmDash, legal pages in Markdown.** Keeps legal text under git review, but leaves two ways to
  edit the site.
- **Share the app's D1 database.** One binding fewer, but puts CMS tables and plugin code next to the ledger.
- **Free page composition from EmDash blocks.** Lets an editor add and reorder sections, but every block type still
  needs code, and the page's design and accessibility checks would cover only the orders someone tried.
- **Passkeys, alone or behind an Access gate.** Passkeys alone leave setup open to the first visitor; the gate
  combination is not documented by EmDash.
- **Workers Cache with tag purges.** Saves Worker requests, but adds purge limits and stale pages for a site with little
  traffic.

## Consequences

- Text that used to change only through review now changes in the admin. Legal text is no longer in git history; page
  revisions and D1's 30-day restore are the only record and backup. Tests check the starting content, not what
  production shows: when a code change makes the live text wrong, the PR says so and the owner edits production.
- A new section, or a new order of sections, needs a code change and a release.
- The site becomes a Worker with a database on every request, and a failed database means an error page.
- A fresh production database shows the error page until setup applies the starting content. Production stays behind
  Access until Launch, so only the operator's team can see that window.
- Content and schema do not move between environments by deploy. When a code change adds a field to the content model,
  the editor adds it by hand in each site's admin after that change deploys. The page leaves out a field that is empty
  or missing, so the code and the admin can change in either order. Such PRs carry the `site-content` label, and the
  release PR lists them.
- EmDash upgrades migrate the database on the first request after deploy (`migrations: auto`).
