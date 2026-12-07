# Grill: site content managed in EmDash

Slug: `site-emdash`. Branch: `feat/site-emdash`. Research: `docs/research/emdash-site-cms.md` (EmDash 1.7.1).

## Owner's words

> I've merged PR #205, but I think it needs changes, because the content on the site is to be managed by the emDash
> CMS, rather than generated from Markdown files.

## Decisions

- **EmDash manages site content.** From the owner's words above, not a recommendation. ADR-0009.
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
- **The home page is a fixed set of sections in a fixed order.** Sections live in code; an editor changes their text
  and their lists (features, FAQ, showcase) but cannot add, remove or reorder sections. Hard to reverse. (round 2 Q1,
  accepted by the owner)
- **Screenshots stay generated in the repo; the CMS only picks one by name.** (auto-accepted, round 2 Q2)
- **The sign-up, demo, repository and license links stay in code.** Their labels, and every other link, are site
  content. (auto-accepted, round 2 Q3)
- **The starting content does not follow production edits.** (auto-accepted, round 2 Q4)
- **No automated check of the live text.** Tests check only the starting content. When a code change makes the privacy
  policy wrong, the PR says so and the owner updates production. (round 2 Q5, accepted by the owner)
- **Page revisions are on, and Cloudflare's 30-day D1 restore is the only backup.** The legal text has no git history.
  (round 2 Q6, accepted by the owner)
- **The privacy policy says the site sets no cookies "for visitors".** No section on editor accounts. (auto-accepted,
  round 2 Q7)
- **Staging never selects "Go live"; production selects it at Launch.** (auto-accepted, round 2 Q8)
- **Each environment's admin Access rule allows exactly one email address**, the one on the old staging CMS rule, not
  the `design4.pro` domain. (round 2 Q9, accepted by the owner)
- **Editable home page fields.** (round 3 Q1, accepted by the owner)
  - Every section's titles, texts and button labels are fields: hero (badges, title, lead, the "Try free" label and the
    second button's label for each case, demo on or off), feature cards heading, demo section (title, text, button
    label), MCP section (status badge, title, text), open source section (title, text, "Deploy to Cloudflare" and "View
    on GitHub" labels), FAQ heading, closing call to action (title, text, button labels).
  - Lists an editor fills: showcase items (title, text, the screenshot picked by name from those in code, its
    description for screen readers), feature cards (icon picked from those in code, title, text), FAQ (question, answer).
  - Badges are editable text. FAQ answers are plain text with no links (they also feed the FAQPage structured data).
  - In code: the hero's sample-transactions preview card, the repository figures and their labels, the clone command,
    the license name.
- **Header and footer: fixed link slots with editable words.** Every link label and every footer column title can be
  renamed. Where "Open the app", "Docs" and "Deploy to Cloudflare" point can be changed. Links cannot be added or
  removed, so the AGPL source link always stays. (round 3 Q2, accepted by the owner)
- **Legal page fields: title, description and a rich-text body.** The effective date and the company details are
  written in the body, not separate fields. (round 3 Q3, accepted by the owner)
- **The starting content is written as readable files in `apps/site/seed/`** and the seed file is generated from them;
  a test fails when the two differ. (auto-accepted, round 3 Q4)
- **A unit test ties the starting text to code values.** The starting privacy policy and demo section must state the
  values in code (`DEMO_LIFETIME_MS`, `TRASH_RETENTION_DAYS`, the cookie names). The fixed-string checks in
  `legal.spec.ts` and `demo.spec.ts` are removed. (auto-accepted, round 3 Q5)
- **A PR that needs a production text edit gets the `site-content` label.** The release PR lists those PRs under "Site
  content to update after this release". (round 3 Q6, accepted by the owner)
- **The home page's browser title and search description are fields.** The footer line "Licensed under AGPL-3.0. Built
  on Cloudflare." and the accessibility labels ("Skip to content", "Highlights", "money-tracker.online, home",
  "Repository figures") stay in code. (auto-accepted, round 4 Q1)
- **Exactly two legal pages, `/privacy` and `/terms`.** An editor cannot create pages; a new page needs a code change.
  (auto-accepted, round 4 Q2)
- **A later content model change is added by hand in each site's admin.** After the code change deploys, the owner adds
  the new field in the staging admin and, after the release, in the production admin. The page leaves out any field
  that is empty or missing, so the code and the admin can change in either order. That PR gets the `site-content`
  label. (round 4 Q3, accepted by the owner)
- **The `site-content` label is a reminder, not a CI check.** One line in the PR template asks whether production text
  or the content model needs an edit; the unit test that ties the starting text to code values names the label in its
  failure message. (auto-accepted, round 4 Q4)

## Notes for the setup work

- Read the allowed email address from the Access application "Money Tracker Staging CMS"
  (`staging.money-tracker.online/_emdash`) **before** that application is deleted; both new admin rules use it.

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

Owner's answer to the four put to them (1, 5, 6, 9), verbatim: "accept all". Q2, Q3, Q4, Q7 and Q8 were
auto-accepted.

## Facts settled after round 2

- **Code constants behind the legal text exist.** `DEMO_LIFETIME_MS` (`packages/auth/src/demo.ts`, 4 hours),
  `TRASH_RETENTION_DAYS` (`apps/api/src/lib/purge-trash.ts`, 30), `SIDEBAR_COOKIE` = `mt_sidebar`
  (`apps/web/src/lib/sidebar-state.ts`), `sidebar_state` (`apps/web/src/components/ui/sidebar.tsx`, not exported). The
  e2e checks in `legal.spec.ts` and `demo.spec.ts` ("resets after 4 hours") repeat these as literals, so today they
  catch edits to the text, not code changes.
- **The release PR body lists commits only** (`.github/scripts/release-pr.mjs`); nothing carries a note from a merged
  PR to the release.
- **Text hard-coded outside `home.ts` today:** section headings ("Everything you need to stay on top.", "Questions,
  answered."), button labels ("Try free", "Open the app", "Deploy to Cloudflare", "View on GitHub"), header links,
  repository-figure labels, the footer line "Licensed under AGPL-3.0. Built on Cloudflare.", page titles and
  descriptions (`index.astro`, `privacy.astro`, `terms.astro`), and the hero preview's sample transactions
  (`HeroPreview.tsx`).
- **The footer's Source column is the AGPL section 13 link to the source** (comment in `SiteFooter.astro`).
- **Screenshot names the code knows:** `overview`, `spending`. **Feature icons:** `globe`, `wallet`, `target`, `repeat`.
- **FAQ answers feed the FAQPage JSON-LD as plain text.** EmDash repeaters cannot hold rich text (research, section 5).

## Round 3 (asked 2026-12-07)

1. Home page fields, per section.
2. Header and footer: fixed link slots, editable labels.
3. Legal page fields.
4. Where the starting content is written: readable files converted into the seed file.
5. A unit test ties the starting text to code constants; the e2e literals go.
6. A `site-content` label carries the production reminder into the release PR.

Owner's answer to the four put to them (1, 2, 3, 6), verbatim: "accept all". Q4 and Q5 were auto-accepted.

## Facts settled after round 3

- **Release PR #208 was merged** (2026-12-07 14:22 UTC), so production serves the placeholder legal pages, behind
  Access.
- **The `site-content` label does not exist yet**; the spec creates it.
- **The PR template** (`.github/pull_request_template.md`) has What, Why and How tested; nothing about site content.
- **Text outside the agreed fields:** the home page's browser title and search description (`index.astro`), the footer
  line "Licensed under AGPL-3.0. Built on Cloudflare." (`SiteFooter.astro`), and accessibility labels ("Skip to
  content", "Highlights", "money-tracker.online, home", "Repository figures").
- **No social sharing image** (`og:image`) exists; out of scope.

## Round 4 (asked 2026-12-07)

1. Home page title and description are fields; the footer line and accessibility labels stay in code.
2. Exactly two legal pages; a new page needs a code change.
3. A later content model change: the code shows a section without a missing field; the owner adds it in each admin.
4. The `site-content` label is a reminder in the PR template and the test message, not a CI check.

Owner's answer to the one put to them (3), verbatim: "accept". Q1, Q2 and Q4 were auto-accepted.

## Frontier

Empty after round 4 (2026-12-07). Spec: #224 (full mode, `ready-for-agent`).

Defaults the spec adds where EmDash 1.7.1 or the repo left a gap:

- Seed fields have no help-text property, so the editorial rules go in the collection description and stay as comments
  in the starting content files.
- One URL field each for "Open the app", "Docs" and "Deploy to Cloudflare", used wherever that destination appears,
  including the hero's demo-off button and the open source section's deploy button.
- The staging workflow checks the site and web configs before any deploy step, as production does.
- The deploy tokens gain Workers R2 Storage before the batch merges.

## Spec defaults added after round 2

- The `#features` anchor stays on the first showcase section; with no showcase item it moves to the feature cards.
  Section ids come from the position, not from content.
- The page title suffix " | money-tracker.online" on the legal pages stays in code.
- The FAQPage JSON-LD is built from the FAQ fields.

## Spec defaults added after round 3

- Header and footer words live in one settings entry with a fixed field per link slot, not in EmDash menus (menus let
  an editor add and remove links).
- The error page shown on a database failure has its text in code: the database is what failed.
- The `site-content` label is created with a description that names the release PR section.

## Spec defaults added after round 4

- An empty or missing home page title or description falls back to the text "money-tracker.online" in code, so the page
  never has an empty `<title>`; every other empty or missing field leaves its element out.
- A field the code stops reading stays in each admin until the editor deletes it; it is not shown. Renaming a field is
  adding the new one and dropping the old one.
- The PR template line is an unticked checkbox at the end of the template that names the `site-content` label.

## Shared language

The terms used here are defined in `GLOSSARY.md` under "Website": site, app, legal pages, site content, section,
content model, editor, starting content, Launch, staging.

## Rejected options

- Legal pages staying in Markdown under PR review (round 1 Q1).
- Sharing the app's D1 database or media bucket (round 1 Q6).
- Passkeys alone, or passkeys behind an Access gate (round 1 Q3).
- Workers Cache with tag purges (round 1 Q7).
- MCP endpoint, plugins, co-editing (round 1 Q8).
- Two PRs (round 1 Q9).
- Free page composition from blocks, where an editor adds and reorders sections (round 2 Q1).
- Uploading screenshots as media (round 2 Q2).
- A post-deploy check of the live text (round 2 Q5).
- A scheduled backup job beyond D1's 30-day restore (round 2 Q6).
- Allowing the whole `design4.pro` domain into the admin (round 2 Q9).
- Links inside FAQ answers (round 3 Q1).
- Adding or removing header and footer links in the admin (round 3 Q2).
- Separate fields for the legal pages' effective date and company details (round 3 Q3).
- Editing the footer licence line and the accessibility labels in the admin (round 4 Q1).
- Letting an editor create pages beyond `/privacy` and `/terms` (round 4 Q2).
- Applying content model changes with EmDash's CLI (`emdash schema`): unproven through Cloudflare Access and not safe
  to run twice (round 4 Q3).
- A CI check that a PR touching the content model or the code values carries the `site-content` label (round 4 Q4).
