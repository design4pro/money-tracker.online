# money-tracker.online

Cloudflare-native port of MoneyMatter (AGPL-3.0). Monorepo: pnpm + Turborepo, TypeScript.

- Layout and setup: `README.md`. Port status: `docs/cloudflare-port/PARITY.md`. Ledger decisions: `spikes/ledger-d1/README.md`. Agent roles and flow: `docs/agents/README.md`.
- Commands: `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm test`; e2e per worktree via the `dev-port` skill.
- Check before a PR: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus e2e for UI or API changes.
- Reply in the language the user writes in. Repo files, commits, PR bodies and comments are in English. Personal preferences go in a git-ignored `CLAUDE.local.md`.
- Never read or print `.dev.vars`, `.env*` or credentials.
- Comments describe the current code, not its history.

<important if="you are handling money amounts or writing to the ledger">

- TEXT decimals handled with big.js, never JS floats. Ledger writes go through the per-user `LedgerDO` Durable Object.

</important>

<important if="you are reading, porting from or touching legacy/moneymatter/">

- `legacy/moneymatter/` is read-only upstream. Do not build or edit it; copy logic out and keep the AGPL notices (`NOTICE.md`).

</important>

<important if="you are committing, creating a branch or worktree, pushing, or opening or merging a PR">

- Cut branches from `origin/develop` (worktrees in `../money-tracker.online.worktrees/<slug>`) and open PRs against `develop`; merging deploys staging. `main` only receives the automatic release PR, merged by a maintainer. Do not push to `main`, `develop` or the frozen `staging` branch.

</important>

<important if="you are building or changing UI">

- shadcn/ui only: `apps/web/src/components/ui` holds the official sources, `components.json` is the config. Add components from `apps/web` with `pnpm dlx shadcn@latest add <name>`.
- Keep the accessibility deviations marked in the component files (focus ring strength, `border-input` on outline buttons, link and destructive tokens).
- Follow `PRODUCT.md` and `DESIGN.md`.

</important>
