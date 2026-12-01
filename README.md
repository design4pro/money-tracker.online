# money-tracker.online

Open-source, self-hosted budget tracker and personal finance app, built for Cloudflare
(Workers, D1, Durable Objects, R2, KV, Queues). Multi-currency, investments and a built-in
MCP server for Claude and ChatGPT.

Based on [MoneyMatter](https://github.com/letehaha/moneymatter) (AGPL-3.0). See [NOTICE.md](./NOTICE.md).

## Layout

| Path                   | What                                                      |
| ---------------------- | --------------------------------------------------------- |
| `apps/api`             | Cloudflare Worker (Hono): REST API, MCP, webhooks, queues |
| `packages/shared`      | Types and contracts shared by all apps                    |
| `spikes/ledger-d1`     | Phase 0 spike: ledger on D1 (see its README)              |
| `legacy/moneymatter`   | Upstream snapshot used as the porting source, not built   |
| `docs/cloudflare-port` | Port plan                                                 |

Planned: `apps/web` (TanStack Start + shadcn), `apps/site` (Astro + EmDash), `apps/mobile` (Expo),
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
Ledger writes (transactions, trash, restore, transfers) go through the user's `LedgerDO`. Local setup:
copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars`, then `pnpm -F @mt/api dev`.

## License

AGPL-3.0-only. Users of a hosted instance are entitled to its source (AGPL section 13).
