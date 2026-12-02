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
| `packages/shared`      | Types and contracts shared by all apps                    |
| `spikes/ledger-d1`     | Phase 0 spike: ledger on D1 (see its README)              |
| `legacy/moneymatter`   | Upstream snapshot used as the porting source, not built   |
| `docs/cloudflare-port` | Port plan                                                 |

Planned: `apps/site` (Astro + EmDash), `apps/mobile` (Expo),
`packages/domain`, `packages/auth`.

## Development

Requires Node >= 22.23.4 and pnpm 10.

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm format:check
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

### End-to-end tests

`pnpm -F @mt/web e2e` runs Playwright against `vite dev` (it migrates the local D1 first). Install the browser once with
`pnpm -F @mt/web exec playwright install chromium`, or point `PLAYWRIGHT_CHROMIUM_PATH` at an existing Chromium.
Needs `apps/api/.dev.vars` (see above). CI runs the same suite in the `e2e` job.

## License

AGPL-3.0-only. Users of a hosted instance are entitled to its source (AGPL section 13).

## Email and social sign-in (optional)

Everything below is off until its Worker secrets exist, so the app runs without any of it. Set the values with
`wrangler secret put <NAME>` on the API Worker; never commit them.

| Feature                                        | Secrets                                                    |
| ---------------------------------------------- | ---------------------------------------------------------- |
| Email verification and password reset (Resend) | `RESEND_API_KEY`, `EMAIL_FROM` (domain verified in Resend) |
| Sign in with Google                            | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                 |
| Sign in with GitHub                            | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`                 |

With email configured, new accounts must verify their address before signing in. In production set `BASE_URL` to the
public origin of the web app (it forwards `/api/*`), because that origin is what appears in emailed links and in the
OAuth callback URL `<BASE_URL>/api/auth/callback/<provider>` to register with the provider.
