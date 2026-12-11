# money-tracker.online

Open-source, self-hosted budget tracker and personal finance app, built for Cloudflare
(Workers, D1, Durable Objects, R2, KV, Queues). Multi-currency, investments and a built-in
MCP server for Claude and ChatGPT.

Based on [MoneyMatter](https://github.com/letehaha/moneymatter) (AGPL-3.0). See [NOTICE.md](./NOTICE.md).

## Layout

| Path                   | What                                                      |
| ---------------------- | --------------------------------------------------------- |
| `apps/api`             | Cloudflare Worker (Hono): REST API, MCP, webhooks, queues |
| `apps/web`             | TanStack Start + shadcn: sign-in, accounts, transactions  |
| `apps/site`            | Astro marketing site (home page), Cloudflare Worker       |
| `packages/shared`      | Types and contracts shared by all apps                    |
| `spikes/ledger-d1`     | Phase 0 spike: ledger on D1 (see its README)              |
| `legacy/moneymatter`   | Upstream snapshot used as the porting source, not built   |
| `docs/cloudflare-port` | Port plan                                                 |

Planned: `apps/mobile` (Expo),
`packages/domain`, `packages/auth`.

## Development

Requires Node >= 22.23.4 and pnpm 10.

```sh
pnpm install
pnpm check
```

## API

`apps/api` serves `/api/auth/*` (Better Auth) and, behind a session cookie, `/api/currencies`, `/api/settings`,
`/api/accounts`, `/api/categories`, `/api/transactions` and `/api/transfers`. Money travels as decimal strings.
When `refAmount` (or an account's `refInitialBalance`) is omitted it is computed in the user's base currency at
the rate of the transaction's day, rounded to the base currency's decimals. Without a base currency the mirror equals the amount; with one but no
rate the API answers 422 and the client sends the value itself. Transactions can be edited (`PATCH /api/transactions/:id`; the account cannot change). `GET /api/rates?base&quote&date`
returns the newest stored quote on or before the day. A daily Cron Trigger stores the ECB reference rates (via
Frankfurter, no key) against EUR; other pairs are inverted or derived through EUR.
Ledger writes (transactions, trash, restore, transfers) go through the user's `LedgerDO`. Local setup:
copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars`, then `pnpm -F @mt/api dev`.

## Web

`apps/web` renders on a Worker and forwards `/api/*` to the API Worker through a service binding, so the session
cookie is first-party. Its origin must be in the API's `TRUSTED_ORIGINS` (`.dev.vars.example` has the dev value).

```sh
cp apps/api/.dev.vars.example apps/api/.dev.vars
pnpm -F @mt/web db:migrate   # local D1, same state directory `vite dev` uses
pnpm -F @mt/web dev          # http://localhost:5173, starts the API Worker alongside
```

### Sample data

A deterministic sample ledger (base USD; a current account, savings, a PLN cash wallet and a EUR credit card; 36 months
of transactions with transfers, splits, planned and excluded rows; budget, goals, recurring payments, watchlist and FIRE
preferences) fills every dashboard widget. `LedgerDO.seedSampleData({ today, seed })` builds it
(`apps/api/src/lib/sample-data.ts`) and applies it through the atomic restore, so a user who already has an account or
a transaction is refused and nothing is written. Amounts are priced with the stored exchange rates; locally the fixture
rates for EUR and PLN are stored first (`sample-rates.ts`). Remote databases are never touched: the route below answers
404 unless `ENABLE_DEV_SEED=true` is in `apps/api/.dev.vars` (the example has it) and `BASE_URL` is a local host.

```sh
pnpm -F @mt/web dev --port <port> --strictPort   # the app, with the API Worker alongside
pnpm -F @mt/api seed:sample --url http://localhost:<port> --email demo@example.com
```

The command signs the user up (or in) and calls `POST /api/dev/sample-data`; its origin must be in `TRUSTED_ORIGINS`.
Sign in afterwards with the email and the `--password` (default `correct horse battery`). In e2e specs call
`seedSampleData(page)` from `apps/web/e2e/api.ts` after `signUpByApi(page)`.

`seed:sample` also takes `--today YYYY-MM-DD` (the route's `today` field) to count the history back from a fixed day.

### Site screenshots

The home page's screenshots are WebP files in `apps/site/src/assets/screenshots/`, committed. Regenerate them with
`pnpm -F @mt/site screenshots` after `pnpm exec playwright install chromium` (or with `PLAYWRIGHT_CHROMIUM_PATH` set):
the script starts the app on `SCREENSHOT_PORT` (default 5173, which must be in `TRUSTED_ORIGINS`), seeds a throwaway
user at a fixed day and captures the dashboard at 1280 px and 375 px, light and dark. See DESIGN.md, "Screenshots".

### End-to-end tests

`pnpm e2e:web e2e/<name>.spec.ts` runs Playwright against its own `vite dev` on a free port it takes for the worktree (it
migrates the local D1 first); leave out the spec paths to run the whole suite, and add Playwright options such as
`--workers=2`. `pnpm e2e:site` does the same for the site, and `pnpm e2e:web:burn-in <spec...>` repeats each spec 5 times
without retries, as CI's burn-in job does on pull requests, except those into `main`. `pnpm setup:worktree` in a fresh
worktree installs the dependencies, copies
`.dev.vars` and installs the browser (`pnpm -F @mt/web exec playwright install chromium`); or point `PLAYWRIGHT_CHROMIUM_PATH` at an existing Chromium.
Needs `apps/api/.dev.vars` (see above) with `http://localhost:<port>` in `TRUSTED_ORIGINS`, or sign-in fails with
"Invalid origin". The e2e scripts get the port from `pnpm -s dev:port <role>`, which prints a free port and adds it there,
copying `.dev.vars` from the example first when it is missing; run it yourself for `vite dev`.

Outside CI the Playwright config refuses to start without `E2E_PORT`, on 5173 or 4321 (the dev servers' ports), or from
the main checkout rather than a git worktree (`E2E_ALLOW_MAIN_CHECKOUT=1` overrides that). In CI (`CI` set to anything
but empty, `0` or `false`) it defaults to 5173; the `e2e` job runs the same suite. Playwright starts its own server and
fails when something already answers on the port, since that could be another worktree's branch; set
`E2E_REUSE_SERVER=1` to run against a server you started yourself on that port (ignored in CI).

## License

AGPL-3.0-only. Users of a hosted instance are entitled to its source (AGPL section 13).

## Email and social sign-in (optional)

Everything below is off until its secrets exist, so the app runs (and CI passes) without any of it. With email
configured, new accounts must verify their address before signing in.

| Feature                                        | Secrets                                                    |
| ---------------------------------------------- | ---------------------------------------------------------- |
| Email verification and password reset (Resend) | `RESEND_API_KEY`, `EMAIL_FROM` (domain verified in Resend) |
| Sign in with Google                            | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                 |
| Sign in with GitHub                            | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`                 |

### Environments

Use separate credentials per environment (local, staging or preview, production). The deciding value is `BASE_URL`:
it is the public origin of the web app (the web Worker forwards `/api/*` to the API), it appears in emailed links, and
the OAuth callback is `<BASE_URL>/api/auth/callback/<provider>`.

| Environment | `BASE_URL` and `TRUSTED_ORIGINS`                          | Resend                                                  | Google and GitHub                              |
| ----------- | --------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------- |
| Local       | `http://localhost:5173`                                   | Leave unset (verification stays off), or use a test key | Separate OAuth apps with localhost URLs        |
| Staging     | its own origin, for example `https://staging.example.com` | Own API key, same verified domain, own sender address   | Own OAuth apps, callback on the staging origin |
| Production  | `https://app.money-tracker.online`                        | Own API key, verified production domain                 | Own OAuth apps, callback on production         |

GitHub allows exactly one callback URL per OAuth app, so it needs one app per environment. Google allows several redirect
URIs per client, but one client per environment keeps secrets revocable independently. Resend keys should be per
environment for the same reason; a domain is verified once per Resend account and can be shared.

Passkeys need no secret or variable of their own: they are tied to the host of `BASE_URL`, and a passkey ceremony is
accepted from `BASE_URL`'s origin or an exact `TRUSTED_ORIGINS` entry
([ADR-0010](docs/adr/0010-passkey-relying-party-is-the-app-host.md)). A passkey made on one environment does not work on
another, and changing the app's host strands every passkey made on the old one.

### Resend

1. resend.com, **Domains**, **Add domain** (a subdomain such as `mail.money-tracker.online` keeps it apart from other
   mail). Add the SPF, DKIM and return-path DNS records it lists at your DNS provider and press **Verify**.
2. **API Keys**, **Create API key**, permission **Sending access**, restricted to that domain. Copy it once.
3. `EMAIL_FROM` is the sender on that domain, for example `money-tracker <no-reply@mail.money-tracker.online>`.
   Without a verified domain Resend only delivers from `onboarding@resend.dev` to the account owner's own address.

### Google

1. console.cloud.google.com, create or pick a project, **APIs & Services**, **OAuth consent screen**: user type
   External, app name, support email. Scopes: `openid`, `email`, `profile` (the defaults used here need no Google
   review). While the app is in _Testing_ only listed test users can sign in; **Publish app** for everyone.
2. **Credentials**, **Create credentials**, **OAuth client ID**, type **Web application**. Under **Authorized redirect
   URIs** add `<BASE_URL>/api/auth/callback/google` (exact match, no wildcards).
3. Copy the client ID and client secret.

### GitHub

1. github.com, **Settings**, **Developer settings**, **OAuth Apps**, **New OAuth App** (use the organization's settings
   to own it by the organization).
2. Homepage URL is the web origin; **Authorization callback URL** is `<BASE_URL>/api/auth/callback/github`.
3. **Generate a new client secret** and copy the client ID and secret. The requested scopes are `read:user` and
   `user:email`.

### Where to store the values

| Where                                      | What goes there                                                                                           |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `apps/api/.dev.vars` (git-ignored)         | Local values. Copy `.dev.vars.example` and add the names above; `vite dev` and `wrangler dev` read it.    |
| `wrangler secret put <NAME>` (API Worker)  | Deployed values, one command per name; the value is prompted for, so it stays out of shell history.       |
| `wrangler.jsonc` `vars` (per environment)  | Non-secret `BASE_URL` and `TRUSTED_ORIGINS` only.                                                         |
| Cloudflare Secrets Store (optional, later) | Only worth it to share one secret across several Workers; one API Worker does not need it.                |
| GitHub Actions secrets                     | Not needed for these values: tests mock the providers and e2e runs without keys. Deploy credentials only. |

Never put a key in the repository, a pull request, an issue, a chat or a log; rotate it at the provider if one leaks.
Staging and production need their own Worker (or a `[env.<name>]` block in `apps/api/wrangler.jsonc`) so
`wrangler secret put <NAME> --env <name>` writes to the right place.

## Staging

`env.staging` in the API and web `wrangler.jsonc` files deploys a second pair of Workers, `money-tracker-api-staging` and
`money-tracker-web-staging`, on `https://staging.money-tracker.online` (a Custom Domain on the web Worker; the API
has no public route, only the service binding). The API uses its own D1 database `money-tracker-staging` and no Cron
Trigger. `apps/site/wrangler.jsonc` has an `env.staging` too: the Worker `money-tracker-site-staging` on
`https://site-staging.money-tracker.online`. Once per environment:

```sh
wrangler d1 create money-tracker-staging        # put the id in apps/api/wrangler.jsonc, env.staging
for name in BETTER_AUTH_SECRET RESEND_API_KEY EMAIL_FROM GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET; do
  pnpm -F @mt/api exec wrangler secret put "$name" --env staging
done
```

Staging deployment runs only via the authorized develop → staging CI path described below; there is no agent manual fallback.

The web script builds with `CLOUDFLARE_ENV=staging`, which makes the Vite plugin resolve `env.staging` (a plain `wrangler deploy --env staging`
after an ordinary build would still bind the production API).

The OAuth clients need the callback `https://staging.money-tracker.online/api/auth/callback/<google|github>`.

### Automatic deploys

Pushing to the `develop` branch runs `.github/workflows/deploy-staging.yml`: the gate (`format:check`, `typecheck`,
`test`) and the e2e tests, then the D1 migrations, the API, the web app and the site, all against the staging
environment. The workflow can also be started by hand from the Actions tab; the build and deploy jobs only run for `develop`. Limit the deployment branches of the GitHub environment `staging` to `develop` only (Settings, Environments) so no
other branch can read its secrets.

The GitHub environment `staging` needs two secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token
needs these permissions:

- Account: Workers Scripts Edit, D1 Edit, Workers KV Storage Edit, Workers R2 Storage Edit (for the site's media
  bucket; without it the upload of a Worker with an R2 binding is refused), Account Settings Read.
- Zone `money-tracker.online`: Workers Routes Edit, DNS Edit (for the Custom Domains).

The workflow keeps the repository's code away from the token. The `build` job has no environment and no secrets: it
installs the dependencies (install scripts included), builds the web app and the site with `CLOUDFLARE_ENV=staging`,
bundles the API with `wrangler deploy --dry-run --outdir`, and uploads those outputs as an artifact. The `deploy` job
gets the token and runs no code from the checkout. It installs the wrangler version pinned in the workflow from npm,
outside the checkout and without install scripts, reads from the checkout only `apps/api/wrangler.jsonc`, the D1
migrations and the app directories (for config redirects and `.env*` files), and deploys the API bundle with
`--no-bundle` and the web and site outputs with their generated configs. Before each wrangler call it resolves the
config that call reads with the pinned wrangler and checks it:

- every key either keeps the value wrangler gives a config that sets only a name, or is on the workflow's list of
  reviewed keys (`KNOWN`) and passes that key's check; objects and list entries inside those keys set only the fields
  listed for them, while the values inside `vars`, `compatibility_flags`, the `assets` settings and the class lists of
  `migrations` are accepted as they are. Any other key fails, including keys a newer wrangler adds and keys the pinned
  wrangler does not resolve. `exports`, `workflows`, `account_id` and `build` are refused outright;
- the Worker name, D1 databases (also the one `d1 migrations apply` picks), KV namespace ids, route hosts, and the
  Workers named by service bindings, Durable Object bindings, tail consumers and class transfers must be on the
  staging allowlists in the workflow;
- no config redirect (`.wrangler/deploy/config.json`) or `.env*` file in the app directory;
- the main module, `base_dir`, assets directory and D1 `migrations_dir` (with `\` read as `/`) must exist, and they
  and every source map that exists (unless `upload_source_maps` is `false`; each `sourceMappingURL` is read as
  wrangler's upload reader reads it, up to the next `\n` and trimmed) must resolve inside the build output or the
  migrations folder, with no symbolic link in them or on the way to the build output or the migrations folder.

Not covered:

- the workflow file itself. It comes from the pushed commit, so a pull request merged into `develop` can change the
  checks, the allowlists and the deploy steps. Protect it outside the file: a CODEOWNERS entry for `.github/` with code
  owner review required on `develop` (branch protection or a ruleset), or required reviewers on the GitHub
  environment `staging`, so each deploy waits for an approval;
- what the deployed code does on staging, the SQL in the migrations, the contents of the uploaded assets, and the
  dependencies npm resolves for the pinned wrangler (they are not locked);
- the second source-map reader wrangler runs when a deploy fails with API error 10021. It takes any
  `# sourceMappingURL=` and resolves `file://` URLs, so the files it reads may have their `sources` names printed to
  the CI log; they are not uploaded.

The checks are not a security boundary. The token can still change the production Workers and the production D1
database, so a config the check misreads would reach them. The boundary is a token that cannot: scope it to the
staging Workers and the `money-tracker-staging` database where Cloudflare allows it, or issue it from a separate
Cloudflare account for staging. That is the repository owner's step. When `wrangler` moves in `pnpm-lock.yaml`, move
`WRANGLER_VERSION` in the workflow with it, and review each key the check then reports before adding it to `KNOWN`.

No manual deployment fallback: deploys run only from CI.

### Branches and releases

`develop` is the integration and default branch: cut from `origin/develop`, open feature PRs against `develop`.
Merging deploys environment `staging`. Never push directly to `main` or `develop`.
Worktrees live outside the checkout: `../money-tracker.online.worktrees/<branch-slug>`.

After a successful push-triggered "Deploy staging" run on `develop`, `release-pr.yml` creates or updates one
`develop` -> `main` release PR with the commits since main and staging-run evidence. The automation skips runs whose SHA is no longer develop and records the deployed SHA. Branch movement can still race the final API write; whoever merges checks that evidence against the release head first. Enable **Settings -> Actions -> General -> Workflow permissions -> Allow GitHub Actions to create
and approve pull requests**; creation fails with a clear error otherwise.
`GITHUB_TOKEN`-created PRs do not fire `pull_request` workflows: `ci.yml` and `source-branch.yml` also run on pushes to
`develop`, providing the main ruleset's exact `check`, `e2e`, `source-branch` contexts on that head SHA.
`source-branch` rejects any PR into main not from this repository's develop.
The lead agent or a maintainer merges the release, with a merge commit (no squash/rebase), once its required checks and the staging deploy of its head are green; that push deploys production.

### Retired branch and environment policy

The former `staging` branch is retired and archived as the tag `archive/staging`; it is not a CI or deployment source.
Never delete existing user worktrees.
The GitHub environment `staging` remains named `staging`; its deployment-branch policy should allow only `develop`.
If the retired branch is still listed there, a maintainer removes that policy entry in Settings -> Environments.
The production environment remains limited to `main`. No workflow changes repository settings automatically.

## Production

`.github/workflows/deploy-production.yml` runs on push to `main` or a main-only manual dispatch, with serialized,
non-cancelling concurrency. Like staging it gates on check/e2e/build without credentials and deploys only artifacts
using a pinned, independently installed Wrangler, no checkout code, explicit config/path checks and production-only
allowlists. The existing production scripts select **top-level** configs, not `env.production`; so does this workflow.
It applies D1 migrations, then API, web and site, through GitHub environment `production`.

**Owner prerequisites before the first release (intentionally fail-closed until done):**

- A maintainer enables Actions PR creation as above and adds `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` as secrets of
  environment `production`, scoped to production resources, with the permissions listed under
  [Automatic deploys](#automatic-deploys). Missing names produce actionable `::error::` messages.
- Pin the real production D1 id in `apps/api/wrangler.jsonc` and `PRODUCTION_API_D1_IDS` in the production workflow.
  The production config pins `money-tracker` (`85abc119-3413-48ba-99b7-3b30ef984cbd`); no database is guessed or created.
- Set the production API's top-level `BASE_URL` and `TRUSTED_ORIGINS` to `https://app.money-tracker.online`;
  localhost values are deliberately rejected.
- Pin the real production site's SESSION KV id in `apps/site/wrangler.jsonc` and `PRODUCTION_KV_IDS`.
  An unpinned/generated namespace is deliberately rejected, never auto-provisioned by this workflow.
  The production site pins `money-tracker-site-session` (`79ec6b991f3845a7b4743a4adc763dfd`), also allowlisted in the workflow.
- Keep production Worker secrets (including `BETTER_AUTH_SECRET`, and optional providers above) in Cloudflare,
  not this repository or CI logs. Review routes/bindings before releasing.

These checks are guardrails, not a token security boundary. Human review/environment policy and narrowly scoped
tokens remain necessary. No production deployment, resource provisioning or settings change is part of these PRs.

## Marketing site (`apps/site`)

Astro 7 with the Cloudflare adapter and React components copied from shadcn/ui (the same ones as `apps/web`, rendered on the server without client JS). The words of the home page, header, footer and legal pages come from [EmDash](#site-cms-emdash); the starting content is in `seed/` (regenerate `seed.json` with `pnpm -F @mt/site seed:generate`), and what stays in code is in `src/lib/code-content.ts` and the components; the design tokens in `src/styles/global.css` are a copy of `apps/web/src/styles.css` until `packages/ui-tokens` exists.

```sh
pnpm -F @mt/site dev
pnpm e2e:site e2e/<name>.spec.ts   # Playwright with axe (WCAG 2.2 AA, light and dark)
```

The demo section, the "View live demo" buttons and the footer's "Live demo" link are built only with `PUBLIC_DEMO_ENABLED=true` (off by default). The link goes to the production app's `/demo`, which works while the production API has `DEMO_ENABLED` set to `true` (`apps/api/wrangler.jsonc`, the kill switch of `POST /api/demo`). To show the link, set the repository variable `SITE_DEMO_ENABLED` to `true` and run the production deploy again; when the API's demo is switched off, switch the link off the same way. Staging stays off, because the staging site links to the production app. `pnpm e2e:site` tests both builds.

Starting a demo needs a Cloudflare Turnstile pass and fits daily limits ([ADR 0011](docs/adr/0011-demo-start-needs-turnstile-and-daily-limits.md)). Each API Worker takes the widget's two keys as secrets, `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`; while either is missing its demo stays off (404). Local runs and CI use Cloudflare's test keys from `apps/api/.dev.vars.example`. The limits per UTC day are 300 starts in total (`DEMO_DAILY_LIMIT`) and 10 per address (`DEMO_ADDRESS_DAILY_LIMIT`), both optional vars of the API. To create the widget, set the secrets, publish the privacy text and turn the site's link on, run `bash scripts/demo-turnstile-wizard.sh` (it resumes from a stage number: `bash scripts/demo-turnstile-wizard.sh 3`).

Staging reuses its existing KV namespace for the adapter's `SESSION` binding (pinned by id in `apps/site/wrangler.jsonc`); production must pin its own id before CI deployment; unpinned automatic provisioning is rejected. The app stays on `app.money-tracker.online`.

### Site CMS (EmDash)

The site content of the home page, the Privacy Policy and the Terms of Service is edited in EmDash at `/_emdash/admin`
on each host ([ADR 0009](docs/adr/0009-site-content-lives-in-emdash.md)). Production holds the real content; nothing
copies it between environments.

|                            | Production                 | Staging                             |
| -------------------------- | -------------------------- | ----------------------------------- |
| Host                       | `money-tracker.online`     | `site-staging.money-tracker.online` |
| Worker                     | `money-tracker-site`       | `money-tracker-site-staging`        |
| D1 (binding `DB`)          | `money-tracker-site`       | `money-tracker-site-staging`        |
| R2 media (binding `MEDIA`) | `money-tracker-site-media` | `money-tracker-site-staging-media`  |

The site never binds the app's databases. Editors sign in through Cloudflare Access, with two self-hosted
applications per host:

- `/_emdash/*`: an Allow policy for exactly one email address. Keep the address out of the repository.
- `/_emdash/api/media/file` (no `*`, so it covers the files below it): a Bypass policy for Everyone, so visitors can
  load uploaded media.

Each Worker needs the secret `CF_ACCESS_AUDIENCE`, the AUD tag of its `/_emdash/*` application
(`pnpm -F @mt/site exec wrangler secret put CF_ACCESS_AUDIENCE --name <Worker>`). The deploy tokens need the permissions
under [Automatic deploys](#automatic-deploys), Workers R2 Storage Edit included.

A wizard walks the owner through these steps and the first sign-in. It saves no value:

```sh
bash scripts/site-emdash-wizard.sh      # stages 1-7: plan, token, Access, secret (before the first deploy)
bash scripts/site-emdash-wizard.sh 8    # stages 8-10: first sign-in and legal text (after the deploys)
```

Create the `/_emdash/*` application before the first deploy: on a fresh database, whoever reaches EmDash's setup can
complete it. A PR that needs production text or the content model edited carries the `site-content` label, and the
release PR lists it under "Site content to update after this release".

Agent roles and workflow: [docs/agents/README.md](docs/agents/README.md).
