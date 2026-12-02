# money-tracker.online

Cloudflare-native port of MoneyMatter (AGPL-3.0). Monorepo: pnpm + Turborepo, TypeScript.

- Layout and plan: `README.md`, port status `docs/cloudflare-port/PARITY.md`. Ledger decisions: `spikes/ledger-d1/README.md`.
- `legacy/moneymatter/` is the upstream snapshot we port from. Do not build or edit it; copy logic out and keep the AGPL notices (`NOTICE.md`).
- Checks before a PR: `pnpm format:check && pnpm typecheck && pnpm test`.
- Money: TEXT decimals handled with big.js, never JS floats. Ledger writes go through a per-user Durable Object.
- Work on a branch and open a PR; do not push to `main`.
- Comments describe the current code, not its history.
- Agent team: the `lead` agent routes tasks to specialists in `.claude/agents/`; see `docs/agents/README.md`.
