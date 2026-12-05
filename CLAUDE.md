# money-tracker.online

Cloudflare-native port of MoneyMatter (AGPL-3.0). Monorepo: pnpm + Turborepo, TypeScript.

- Layout and plan: `README.md`, port status `docs/cloudflare-port/PARITY.md`. Ledger decisions: `spikes/ledger-d1/README.md`.
- `legacy/moneymatter/` is the upstream snapshot we port from. Do not build or edit it; copy logic out and keep the AGPL notices (`NOTICE.md`).
- Checks before a PR: `pnpm format:check && pnpm typecheck && pnpm test`.
- Money: TEXT decimals handled with big.js, never JS floats. Ledger writes go through a per-user Durable Object.
- Cut branches from `origin/develop` and open PRs against `develop` (merging deploys staging). `main` only receives the automatic release PR from `develop`; only Rafał merges it, triggering production CI. Do not push to `main`, `develop` or the frozen `staging` branch.
- Comments describe the current code, not its history.
- UI: shadcn/ui only (`apps/web/src/components/ui` holds the official sources, `components.json` is the config). The shadcn MCP server (`.mcp.json`) and skill (`.agents/skills/shadcn`) are set up; add components with `pnpm dlx shadcn@latest add <name>` from `apps/web`, and keep the accessibility deviations marked in the component files (focus ring strength, `border-input` on outline buttons, link and destructive tokens).
- Never read or print `.dev.vars`, `.env*` or credentials; risky actions and who runs them: `docs/agents/OPTIMIZATION.md`.
- Agent team: the `lead` agent routes tasks to specialists in `.claude/agents/`; see `docs/agents/README.md`.

- Worktrees belong outside the checkout: `../money-tracker.online.worktrees/<branch-slug>`; never remove existing user worktrees.

- Autonomous delivery follows `docs/agents/SDLC.md`: frozen AC-n, baseline, findings register, at most 2 repair cycles and independent PASS on current head.
